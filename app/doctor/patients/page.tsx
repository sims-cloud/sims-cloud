"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import DoctorNav from "@/app/components/DoctorNav";

type Patient = {
  id: string;
  full_name: string | null;
};

type Device = {
  id: string;
  patient_id: string;
  device_code: string;
  device_name: string | null;
  remaining_doses: number;
  total_doses: number;
  status: string;
  last_sync: string | null;
};

type Usage = {
  id: number;
  patient_id: string;
  activation_detected: boolean;
  used_at: string;
};

type PatientRow = {
  id: string;
  name: string;
  deviceCode: string;
  deviceName: string;
  remainingDoses: number | null;
  totalDoses: number | null;
  status: string;
  totalUsage: number;
  lastUsage: string | null;
};

export default function DoctorPatientsPage() {
  const router = useRouter();

  const [patients, setPatients] = useState<Patient[]>([]);
  const [unassignedPatients, setUnassignedPatients] = useState<Patient[]>([]);

  const [devices, setDevices] = useState<Device[]>([]);
  const [usage, setUsage] = useState<Usage[]>([]);

  const [search, setSearch] = useState("");
  const [unassignedSearch, setUnassignedSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [assigningPatientId, setAssigningPatientId] =
    useState<string | null>(null);

  // ==================================================
  // ASSIGN DEVICE STATES
  // ==================================================
  const [devicePatient, setDevicePatient] =
    useState<PatientRow | null>(null);

  const [deviceCode, setDeviceCode] = useState("");
  const [deviceName, setDeviceName] =
    useState("SIMS Smart Inhaler");

  const [totalDoses, setTotalDoses] = useState("200");
  const [assigningDevice, setAssigningDevice] = useState(false);

  const [currentTime, setCurrentTime] = useState(Date.now());

  // ==================================================
  // DEVICE ONLINE/OFFLINE
  // Heartbeat every 3 seconds
  // Offline after 8 seconds
  // ==================================================
  const DEVICE_OFFLINE_AFTER = 8 * 1000;

  // ==================================================
  // INITIAL LOAD
  // ==================================================
  useEffect(() => {
    loadPatients();
  }, []);

  // ==================================================
  // CLOCK FOR ONLINE/OFFLINE STATUS
  // ==================================================
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, []);

  // ==================================================
  // LOAD PATIENTS
  // ==================================================
  async function loadPatients() {
    try {
      setLoading(true);
      setMessage("");

      // CHECK LOGIN
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      // CHECK DOCTOR PROFILE
      const { data: doctorProfile, error: doctorError } =
        await supabase
          .from("profiles")
          .select("id, role")
          .eq("id", user.id)
          .single();

      if (doctorError || !doctorProfile) {
        console.error(doctorError);
        setMessage("Unable to load doctor profile.");
        return;
      }

      if (doctorProfile.role !== "doctor") {
        if (doctorProfile.role === "patient") {
          router.push("/patient/dashboard");
          return;
        }

        router.push("/login");
        return;
      }

      // ==================================================
      // GET ALL PATIENT ASSIGNMENTS
      // ==================================================
      const { data: allAssignments, error: allAssignmentError } =
        await supabase
          .from("doctor_patients")
          .select("doctor_id, patient_id");

      if (allAssignmentError) {
        console.error(allAssignmentError);
        setMessage("Unable to load patient assignments.");
        return;
      }

      // PATIENTS ASSIGNED TO CURRENT DOCTOR
      const currentDoctorAssignments =
        allAssignments?.filter(
          (assignment) => assignment.doctor_id === user.id
        ) || [];

      const patientIds = currentDoctorAssignments.map(
        (assignment) => assignment.patient_id
      );

      // ALL PATIENT IDS THAT ALREADY HAVE A DOCTOR
      const assignedPatientIds = new Set(
        (allAssignments || []).map(
          (assignment) => assignment.patient_id
        )
      );

      // ==================================================
      // GET PATIENTS VISIBLE TO DOCTOR
      // ==================================================
      const {
        data: visiblePatientData,
        error: visiblePatientError,
      } = await supabase
        .from("profiles")
        .select("id, full_name")
        .eq("role", "patient")
        .order("full_name", { ascending: true });

      if (visiblePatientError) {
        console.error(visiblePatientError);
        setMessage("Unable to load patient information.");
        return;
      }

      const visiblePatients = visiblePatientData || [];

      // CURRENT DOCTOR PATIENTS
      const assignedPatients = visiblePatients.filter((patient) =>
        patientIds.includes(patient.id)
      );

      // PATIENTS WAITING FOR ASSIGNMENT
      const waitingPatients = visiblePatients.filter(
        (patient) => !assignedPatientIds.has(patient.id)
      );

      setPatients(assignedPatients);
      setUnassignedPatients(waitingPatients);

      // CURRENT DOCTOR HAS NO PATIENTS
      if (patientIds.length === 0) {
        setDevices([]);
        setUsage([]);
        return;
      }

      // ==================================================
      // GET DEVICES
      // ==================================================
      const { data: deviceData, error: deviceError } =
        await supabase
          .from("devices")
          .select(
            "id, patient_id, device_code, device_name, remaining_doses, total_doses, status, last_sync"
          )
          .in("patient_id", patientIds);

      if (deviceError) {
        console.error(deviceError);
        setMessage("Unable to load patient devices.");
        return;
      }

      // ==================================================
      // GET USAGE
      // ==================================================
      const { data: usageData, error: usageError } =
        await supabase
          .from("inhaler_usage")
          .select(
            "id, patient_id, activation_detected, used_at"
          )
          .in("patient_id", patientIds)
          .eq("activation_detected", true)
          .order("used_at", { ascending: false });

      if (usageError) {
        console.error(usageError);
        setMessage("Unable to load inhaler usage.");
        return;
      }

      setDevices(deviceData || []);
      setUsage(usageData || []);
    } catch (error) {
      console.error(error);
      setMessage(
        "Something went wrong while loading patients."
      );
    } finally {
      setLoading(false);
    }
  }

  // ==================================================
  // ASSIGN PATIENT TO CURRENT DOCTOR
  // ==================================================
  async function assignPatient(
    patientId: string,
    patientName: string
  ) {
    try {
      setMessage("");
      setSuccessMessage("");
      setAssigningPatientId(patientId);

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      // DOUBLE CHECK PATIENT IS STILL UNASSIGNED
      const { data: existingAssignment, error: checkError } =
        await supabase
          .from("doctor_patients")
          .select("id, doctor_id, patient_id")
          .eq("patient_id", patientId)
          .limit(1)
          .maybeSingle();

      if (checkError) {
        console.error(checkError);
        setMessage(
          "Unable to check patient assignment."
        );
        return;
      }

      if (existingAssignment) {
        setMessage(
          "This patient has already been assigned to a doctor."
        );

        await loadPatients();
        return;
      }

      // INSERT ASSIGNMENT
      const { error: assignError } = await supabase
        .from("doctor_patients")
        .insert({
          doctor_id: user.id,
          patient_id: patientId,
        });

      if (assignError) {
        console.error(assignError);

        setMessage(
          "Unable to assign this patient. Please try again."
        );

        return;
      }

      setSuccessMessage(
        `${patientName} has been assigned to you successfully.`
      );

      await loadPatients();
    } catch (error) {
      console.error(error);

      setMessage(
        "Something went wrong while assigning the patient."
      );
    } finally {
      setAssigningPatientId(null);
    }
  }

  // ==================================================
  // ASSIGN DEVICE TO PATIENT
  // ==================================================
  async function assignDevice() {
    if (!devicePatient) return;

    try {
      setMessage("");
      setSuccessMessage("");
      setAssigningDevice(true);

      const cleanDeviceCode =
        deviceCode.trim().toUpperCase();

      const cleanDeviceName = deviceName.trim();
      const doses = Number(totalDoses);

      // VALIDATION
      if (!cleanDeviceCode) {
        setMessage("Please enter a device code.");
        return;
      }

      if (!cleanDeviceName) {
        setMessage("Please enter a device name.");
        return;
      }

      if (!Number.isInteger(doses) || doses <= 0) {
        setMessage(
          "Total doses must be a whole number greater than 0."
        );
        return;
      }

      // ==================================================
      // CHECK PATIENT DOES NOT ALREADY HAVE DEVICE
      // ==================================================
      const {
        data: existingPatientDevice,
        error: patientDeviceError,
      } = await supabase
        .from("devices")
        .select("id, device_code")
        .eq("patient_id", devicePatient.id)
        .limit(1)
        .maybeSingle();

      if (patientDeviceError) {
        console.error(patientDeviceError);
        setMessage("Unable to check patient device.");
        return;
      }

      if (existingPatientDevice) {
        setMessage(
          `${devicePatient.name} already has a device assigned.`
        );

        setDevicePatient(null);
        await loadPatients();
        return;
      }

      // ==================================================
      // CHECK DEVICE CODE IS UNIQUE
      // ==================================================
      const { data: existingCode, error: codeError } =
        await supabase
          .from("devices")
          .select("id, device_code")
          .eq("device_code", cleanDeviceCode)
          .limit(1)
          .maybeSingle();

      if (codeError) {
        console.error(codeError);
        setMessage("Unable to check device code.");
        return;
      }

      if (existingCode) {
        setMessage(
          `Device code ${cleanDeviceCode} is already registered.`
        );
        return;
      }

      // ==================================================
      // CREATE DEVICE
      // ==================================================
      const { error: insertError } = await supabase
        .from("devices")
        .insert({
          device_code: cleanDeviceCode,
          patient_id: devicePatient.id,
          device_name: cleanDeviceName,
          total_doses: doses,
          remaining_doses: doses,
          status: "offline",
          last_sync: null,
        });

      if (insertError) {
        console.error(insertError);

        setMessage(
          "Unable to assign the device. Please try again."
        );

        return;
      }

      // SUCCESS
      setSuccessMessage(
        `${cleanDeviceCode} has been assigned to ${devicePatient.name} successfully.`
      );

      // RESET MODAL
      setDevicePatient(null);
      setDeviceCode("");
      setDeviceName("SIMS Smart Inhaler");
      setTotalDoses("200");

      // REFRESH DATA
      await loadPatients();
    } catch (error) {
      console.error(error);

      setMessage(
        "Something went wrong while assigning the device."
      );
    } finally {
      setAssigningDevice(false);
    }
  }

  // ==================================================
  // DEVICE ONLINE CHECK
  // ==================================================
  function isDeviceOnline(device: Device) {
    if (!device.last_sync) {
      return false;
    }

    const lastSyncTime =
      new Date(device.last_sync).getTime();

    if (Number.isNaN(lastSyncTime)) {
      return false;
    }

    return (
      currentTime - lastSyncTime <=
      DEVICE_OFFLINE_AFTER
    );
  }

  // ==================================================
  // BUILD PATIENT ROWS
  // ==================================================
  const patientRows = useMemo<PatientRow[]>(() => {
    return patients.map((patient) => {
      const device = devices.find(
        (item) => item.patient_id === patient.id
      );

      const patientUsage = usage.filter(
        (item) => item.patient_id === patient.id
      );

      let deviceStatus = "No device";

      if (device) {
        deviceStatus = isDeviceOnline(device)
          ? "online"
          : "offline";
      }

      return {
        id: patient.id,

        name:
          patient.full_name || "Unnamed Patient",

        deviceCode:
          device?.device_code || "Not assigned",

        deviceName:
          device?.device_name || "No device",

        remainingDoses:
          device?.remaining_doses ?? null,

        totalDoses:
          device?.total_doses ?? null,

        status: deviceStatus,

        totalUsage:
          patientUsage.length,

        lastUsage:
          patientUsage.length > 0
            ? patientUsage[0].used_at
            : null,
      };
    });
  }, [
    patients,
    devices,
    usage,
    currentTime,
  ]);

  // ==================================================
  // SEARCH ASSIGNED PATIENTS
  // ==================================================
  const filteredPatients = useMemo(() => {
    const keyword =
      search.trim().toLowerCase();

    if (!keyword) {
      return patientRows;
    }

    return patientRows.filter((patient) => {
      return (
        patient.name
          .toLowerCase()
          .includes(keyword) ||
        patient.deviceCode
          .toLowerCase()
          .includes(keyword)
      );
    });
  }, [patientRows, search]);

  // ==================================================
  // SEARCH UNASSIGNED PATIENTS
  // ==================================================
  const filteredUnassignedPatients = useMemo(() => {
    const keyword =
      unassignedSearch.trim().toLowerCase();

    if (!keyword) {
      return unassignedPatients;
    }

    return unassignedPatients.filter((patient) =>
      (patient.full_name || "Unnamed Patient")
        .toLowerCase()
        .includes(keyword)
    );
  }, [
    unassignedPatients,
    unassignedSearch,
  ]);

  // ==================================================
  // ONLINE DEVICES
  // ==================================================
  const onlineDevices = useMemo(() => {
    return devices.filter((device) =>
      isDeviceOnline(device)
    ).length;
  }, [devices, currentTime]);

  // ==================================================
  // LOADING
  // ==================================================
  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-cyan-400" />

          <p className="mt-4 text-sm text-slate-400">
            Loading patients...
          </p>
        </div>
      </main>
    );
  }

  // ==================================================
  // PAGE
  // ==================================================
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <DoctorNav />

      <div className="mx-auto max-w-7xl px-6 py-8">

        {/* PAGE TITLE */}
        <section>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">
            Patient Management
          </p>

          <h1 className="mt-2 text-3xl font-bold md:text-4xl">
            My Patients
          </h1>

          <p className="mt-3 max-w-2xl text-slate-400">
            View assigned patients, connect newly
            registered patients and monitor smart
            inhaler usage.
          </p>
        </section>

        {/* ERROR */}
        {message && (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {message}
          </div>
        )}

        {/* SUCCESS */}
        {successMessage && (
          <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
            {successMessage}
          </div>
        )}

        {/* SUMMARY */}
        <section className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">

          <SummaryCard
            title="Assigned Patients"
            value={patients.length.toString()}
            subtitle="patients under your care"
          />

          <SummaryCard
            title="Waiting Assignment"
            value={unassignedPatients.length.toString()}
            subtitle="new patients available"
          />

          <SummaryCard
            title="Connected Devices"
            value={devices.length.toString()}
            subtitle="registered inhalers"
          />

          <SummaryCard
            title="Online Devices"
            value={onlineDevices.toString()}
            subtitle="currently online"
          />

        </section>

        {/* ==================================================
            ASSIGNED PATIENTS
        ================================================== */}
        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">

          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">

            <div>
              <p className="text-sm text-slate-500">
                Patient Directory
              </p>

              <h2 className="mt-1 text-xl font-semibold">
                Assigned Patients
              </h2>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">

              <input
                type="text"
                value={search}
                onChange={(e) =>
                  setSearch(e.target.value)
                }
                placeholder="Search patient or device..."
                className="min-w-[240px] rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-cyan-500"
              />

              <button
                onClick={loadPatients}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 transition hover:border-cyan-500 hover:text-cyan-400"
              >
                Refresh
              </button>

            </div>
          </div>

          {filteredPatients.length === 0 ? (
            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-950/50 px-6 py-12 text-center">

              <p className="font-medium text-slate-300">
                No assigned patients
              </p>

              <p className="mt-2 text-sm text-slate-500">
                Assign a newly registered patient
                from the section below.
              </p>

            </div>
          ) : (
            <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">

              {filteredPatients.map((patient) => (
                <div
                  key={patient.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5 transition hover:border-slate-700"
                >

                  {/* NAME */}
                  <div className="flex items-start justify-between gap-4">

                    <div>
                      <p className="text-lg font-semibold text-white">
                        {patient.name}
                      </p>

                      <p className="mt-1 text-sm text-slate-500">
                        {patient.deviceCode}
                      </p>
                    </div>

                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        patient.status === "online"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : patient.status === "offline"
                          ? "bg-red-500/10 text-red-400"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {patient.status}
                    </span>

                  </div>

                  {/* DEVICE INFO */}
                  <div className="mt-5 space-y-3 border-t border-slate-800 pt-5">

                    <InfoRow
                      label="Device"
                      value={patient.deviceName}
                    />

                    <InfoRow
                      label="Remaining Doses"
                      value={
                        patient.remainingDoses !== null &&
                        patient.totalDoses !== null
                          ? `${patient.remainingDoses} / ${patient.totalDoses}`
                          : "-"
                      }
                    />

                    <InfoRow
                      label="Total Usage"
                      value={patient.totalUsage.toString()}
                    />

                    <InfoRow
                      label="Last Usage"
                      value={
                        patient.lastUsage
                          ? formatDateTime(
                              patient.lastUsage
                            )
                          : "No usage"
                      }
                    />

                  </div>

                  {/* ACTION BUTTONS */}
                  <div className="mt-6 space-y-3">

                    {/* SHOW ONLY IF PATIENT HAS NO DEVICE */}
                    {patient.status === "No device" && (
                      <button
                        onClick={() => {
                          setMessage("");
                          setSuccessMessage("");
                          setDevicePatient(patient);
                          setDeviceCode("");
                          setDeviceName(
                            "SIMS Smart Inhaler"
                          );
                          setTotalDoses("200");
                        }}
                        className="w-full rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-400 transition hover:bg-cyan-500 hover:text-slate-950"
                      >
                        Assign Device
                      </button>
                    )}

                    <button
                      onClick={() =>
                        router.push(
                          `/doctor/patient/${patient.id}`
                        )
                      }
                      className="w-full rounded-xl bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
                    >
                      View Patient
                    </button>

                  </div>

                </div>
              ))}

            </div>
          )}

        </section>

        {/* ==================================================
            PATIENTS WAITING FOR ASSIGNMENT
        ================================================== */}
        <section className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-900 p-6">

          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">

            <div>
              <p className="text-sm font-medium text-cyan-400">
                New Registrations
              </p>

              <h2 className="mt-1 text-xl font-semibold">
                Patients Waiting for Assignment
              </h2>

              <p className="mt-2 text-sm text-slate-500">
                Patients who have registered but have
                not yet been assigned to a doctor.
              </p>
            </div>

            <input
              type="text"
              value={unassignedSearch}
              onChange={(e) =>
                setUnassignedSearch(e.target.value)
              }
              placeholder="Search new patient..."
              className="min-w-[240px] rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-cyan-500"
            />

          </div>

          {filteredUnassignedPatients.length === 0 ? (
            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-950/50 px-6 py-10 text-center">

              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-xl text-emerald-400">
                ✓
              </div>

              <p className="mt-4 font-medium text-slate-300">
                No patients waiting
              </p>

              <p className="mt-2 text-sm text-slate-500">
                All currently available patients have
                already been assigned.
              </p>

            </div>
          ) : (
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">

              {filteredUnassignedPatients.map(
                (patient) => {
                  const patientName =
                    patient.full_name ||
                    "Unnamed Patient";

                  const isAssigning =
                    assigningPatientId === patient.id;

                  return (
                    <div
                      key={patient.id}
                      className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5"
                    >

                      <div className="flex items-start gap-4">

                        {/* AVATAR */}
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-cyan-500/10 font-semibold text-cyan-400">
                          {getInitials(patientName)}
                        </div>

                        <div className="min-w-0">

                          <p className="truncate font-semibold text-white">
                            {patientName}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            New Patient
                          </p>

                          <span className="mt-2 inline-block rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
                            Waiting Assignment
                          </span>

                        </div>

                      </div>

                      <button
                        disabled={isAssigning}
                        onClick={() =>
                          assignPatient(
                            patient.id,
                            patientName
                          )
                        }
                        className="mt-5 w-full rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-400 transition hover:bg-cyan-500 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isAssigning
                          ? "Assigning..."
                          : "Assign to Me"}
                      </button>

                    </div>
                  );
                }
              )}

            </div>
          )}

        </section>

        {/* INFORMATION */}
        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4">

          <p className="text-sm leading-6 text-slate-500">
            Newly registered patients appear in the
            waiting list until a doctor accepts the
            patient. Once assigned, the patient will
            appear under My Patients. Patients without
            a smart inhaler can then be assigned a
            device directly from this page.
          </p>

        </section>

      </div>

      {/* ==================================================
          ASSIGN DEVICE MODAL
      ================================================== */}
      {devicePatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">

          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">

            <div className="flex items-start justify-between gap-4">

              <div>
                <p className="text-sm font-medium text-cyan-400">
                  Smart Inhaler
                </p>

                <h2 className="mt-1 text-2xl font-bold text-white">
                  Assign Device
                </h2>

                <p className="mt-2 text-sm text-slate-400">
                  Assign a smart inhaler to{" "}
                  <span className="font-semibold text-white">
                    {devicePatient.name}
                  </span>
                </p>
              </div>

              <button
                onClick={() => setDevicePatient(null)}
                disabled={assigningDevice}
                className="rounded-lg px-3 py-2 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                ✕
              </button>

            </div>

            <div className="mt-6 space-y-5">

              {/* DEVICE CODE */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-300">
                  Device Code
                </label>

                <input
                  type="text"
                  value={deviceCode}
                  onChange={(e) =>
                    setDeviceCode(
                      e.target.value.toUpperCase()
                    )
                  }
                  placeholder="Example: SIMS002"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none placeholder:text-slate-600 focus:border-cyan-500"
                />

                <p className="mt-2 text-xs text-slate-500">
                  Each smart inhaler must have a unique
                  device code.
                </p>
              </div>

              {/* DEVICE NAME */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-300">
                  Device Name
                </label>

                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) =>
                    setDeviceName(e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-cyan-500"
                />
              </div>

              {/* TOTAL DOSES */}
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-300">
                  Total Doses
                </label>

                <input
                  type="number"
                  min="1"
                  step="1"
                  value={totalDoses}
                  onChange={(e) =>
                    setTotalDoses(e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-cyan-500"
                />
              </div>

            </div>

            <div className="mt-7 flex gap-3">

              <button
                onClick={() => setDevicePatient(null)}
                disabled={assigningDevice}
                className="flex-1 rounded-xl border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                onClick={assignDevice}
                disabled={assigningDevice}
                className="flex-1 rounded-xl bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {assigningDevice
                  ? "Assigning..."
                  : "Assign Device"}
              </button>

            </div>

          </div>

        </div>
      )}

    </main>
  );
}

// ==================================================
// SUMMARY CARD
// ==================================================
function SummaryCard({
  title,
  value,
  subtitle,
}: {
  title: string;
  value: string;
  subtitle: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">

      <p className="text-sm text-slate-500">
        {title}
      </p>

      <p className="mt-3 text-3xl font-bold text-white">
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-500">
        {subtitle}
      </p>

    </div>
  );
}

// ==================================================
// INFO ROW
// ==================================================
function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">

      <span className="text-sm text-slate-500">
        {label}
      </span>

      <span className="text-right text-sm font-medium text-slate-300">
        {value}
      </span>

    </div>
  );
}

// ==================================================
// INITIALS
// ==================================================
function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

// ==================================================
// DATE FORMAT
// ==================================================
function formatDateTime(dateString: string) {
  return new Date(dateString).toLocaleString(
    "en-MY",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }
  );
}