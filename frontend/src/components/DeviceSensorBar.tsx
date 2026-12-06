import { useCallback, useEffect, useRef, useState } from "react";
import {
  connectWebBluetoothSensor,
  getSelectedInputId,
  getSelectedOutputId,
  isNativeAndroid,
  listAudioEndpoints,
  selectAudioInput,
  selectAudioOutput,
  unlockWebAudioDevices,
  type AudioEndpoint,
  type BleDeviceInfo,
  type SensorTelemetry,
} from "../audio/deviceBridge";

interface DeviceSensorBarProps {
  mode: "input" | "output" | "both";
  onTelemetryChange?: (telemetry: SensorTelemetry | null) => void;
}

export default function DeviceSensorBar({ mode, onTelemetryChange }: DeviceSensorBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [inputs, setInputs] = useState<AudioEndpoint[]>([]);
  const [outputs, setOutputs] = useState<AudioEndpoint[]>([]);
  const [selectedIn, setSelectedIn] = useState<string>(() => getSelectedInputId());
  const [selectedOut, setSelectedOut] = useState<string>(() => getSelectedOutputId());

  const [scanningBle, setScanningBle] = useState(false);
  const [bleDevices, setBleDevices] = useState<BleDeviceInfo[]>([]);
  const [telemetry, setTelemetry] = useState<SensorTelemetry | null>(null);
  const [phoneMotionActive, setPhoneMotionActive] = useState(false);
  const [phoneMotionVal, setPhoneMotionVal] = useState<number | null>(null);
  const [sensorErr, setSensorErr] = useState<string | null>(null);

  const webBtDisconnectRef = useRef<(() => void) | null>(null);

  const refreshEndpoints = useCallback(async (requestPermission = false) => {
    if (requestPermission && !isNativeAndroid()) {
      const ok = await unlockWebAudioDevices();
      if (!ok) {
        setSensorErr("Allow microphone permission in browser to list paired Bluetooth headsets/speakers by name.");
      } else {
        setSensorErr(null);
      }
    }
    const { inputs: ins, outputs: outs } = await listAudioEndpoints();
    setInputs(ins);
    setOutputs(outs);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listAudioEndpoints().then(({ inputs: ins, outputs: outs }) => {
      if (cancelled) return;
      setInputs(ins);
      setOutputs(outs);
    });
    const onChange = () => {
      void refreshEndpoints();
    };
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", onChange);
    }
    window.addEventListener("caninesense:devices-changed", onChange);

    const onBleDiscovered = (ev: Event) => {
      const detail = (ev as CustomEvent<BleDeviceInfo>).detail;
      if (!detail?.address) return;
      setBleDevices((prev) => {
        const exists = prev.some((d) => d.address === detail.address);
        if (exists) {
          return prev.map((d) => (d.address === detail.address ? { ...d, ...detail } : d));
        }
        return [...prev, detail];
      });
    };

    const onNativeSensor = (ev: Event) => {
      const detail = (ev as CustomEvent<SensorTelemetry>).detail;
      if (!detail) return;
      setTelemetry((prev) => {
        const merged: SensorTelemetry = {
          ...(prev || {}),
          ...detail,
          updatedAt: Date.now(),
        };
        onTelemetryChange?.(merged);
        return merged;
      });
    };

    const onPhoneSensor = (ev: Event) => {
      const detail = (ev as CustomEvent<{ activityLevel?: number }>).detail;
      if (typeof detail?.activityLevel === "number") {
        setPhoneMotionVal(detail.activityLevel);
      }
    };

    window.addEventListener("caninesense:ble-device", onBleDiscovered);
    window.addEventListener("caninesense:sensor-data", onNativeSensor);
    window.addEventListener("caninesense:phone-sensor", onPhoneSensor);

    return () => {
      cancelled = true;
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener("devicechange", onChange);
      }
      window.removeEventListener("caninesense:devices-changed", onChange);
      window.removeEventListener("caninesense:ble-device", onBleDiscovered);
      window.removeEventListener("caninesense:sensor-data", onNativeSensor);
      window.removeEventListener("caninesense:phone-sensor", onPhoneSensor);
    };
  }, [refreshEndpoints, onTelemetryChange]);

  useEffect(() => {
    if (!phoneMotionActive || isNativeAndroid()) return;
    const onMotion = (ev: DeviceMotionEvent) => {
      const acc = ev.accelerationIncludingGravity || ev.acceleration;
      if (!acc) return;
      const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);
      setPhoneMotionVal(Number(mag.toFixed(2)));
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [phoneMotionActive]);

  const btConnected = inputs.some((d) => d.transport === "bluetooth") || outputs.some((d) => d.transport === "bluetooth");

  async function handleConnectBle() {
    setSensorErr(null);
    if (isNativeAndroid() && window.CanineNative?.startBleScan) {
      window.CanineNative.requestPermissions?.();
      setBleDevices([]);
      setScanningBle(true);
      const started = window.CanineNative.startBleScan();
      if (!started) {
        setScanningBle(false);
        setSensorErr("Enable Bluetooth & Location permissions on your Android device to scan BLE sensors.");
      } else {
        window.setTimeout(() => {
          window.CanineNative?.stopBleScan?.();
          setScanningBle(false);
        }, 8000);
      }
      return;
    }

    try {
      setScanningBle(true);
      webBtDisconnectRef.current?.();
      const conn = await connectWebBluetoothSensor((reading) => {
        setTelemetry((prev) => {
          const merged = { ...(prev || {}), ...reading, updatedAt: Date.now() };
          onTelemetryChange?.(merged);
          return merged;
        });
      });
      webBtDisconnectRef.current = conn.disconnect;
    } catch (e: unknown) {
      setSensorErr(e instanceof Error ? e.message : "Could not connect Bluetooth sensor.");
    } finally {
      setScanningBle(false);
    }
  }

  function handleSelectNativeBle(dev: BleDeviceInfo) {
    setSensorErr(null);
    window.CanineNative?.stopBleScan?.();
    setScanningBle(false);
    const ok = window.CanineNative?.connectBleDevice?.(dev.address);
    if (!ok) {
      setSensorErr(`Could not connect to ${dev.name || dev.address}`);
    }
  }

  function handleDisconnectBle() {
    webBtDisconnectRef.current?.();
    webBtDisconnectRef.current = null;
    window.CanineNative?.disconnectBleDevice?.();
    setTelemetry(null);
    onTelemetryChange?.(null);
  }

  function togglePhoneMotion() {
    if (phoneMotionActive) {
      window.CanineNative?.stopPhoneSensors?.();
      setPhoneMotionActive(false);
      setPhoneMotionVal(null);
    } else {
      if (isNativeAndroid()) {
        window.CanineNative?.startPhoneSensors?.();
      }
      setPhoneMotionActive(true);
    }
  }

  return (
    <div
      style={{
        padding: "10px 14px",
        borderRadius: 14,
        background: "rgba(15, 23, 42, 0.035)",
        border: "1px solid rgba(15, 23, 42, 0.1)",
      }}
    >
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span
            className={`badge ${btConnected ? "ok" : ""}`}
            style={{ fontSize: 11.5, fontWeight: 700 }}
          >
            {btConnected ? "Bluetooth Audio Detected" : "Phone / Default Audio"}
          </span>
          {telemetry?.connected && (
            <span className="badge ok" style={{ fontSize: 11.5, fontWeight: 700 }}>
              Sensor: {telemetry.deviceName}
              {telemetry.heartRateBpm ? ` · ${telemetry.heartRateBpm} BPM` : ""}
              {telemetry.temperatureC !== undefined && telemetry.temperatureC !== null ? ` · ${telemetry.temperatureC}°C` : ""}
              {telemetry.batteryPct !== undefined && telemetry.batteryPct !== null ? ` · ${telemetry.batteryPct}%` : ""}
            </span>
          )}
          {phoneMotionActive && phoneMotionVal !== null && (
            <span className="badge" style={{ fontSize: 11.5 }}>
              Motion IMU: {phoneMotionVal} m/s²
            </span>
          )}
        </div>

        <div className="row" style={{ gap: 8 }}>
          {isNativeAndroid() && (
            <button
              type="button"
              className="btn ghost"
              style={{ padding: "4px 10px", fontSize: 12 }}
              onClick={() => {
                window.CanineNative?.requestPermissions?.();
                void refreshEndpoints();
              }}
            >
              Grant Mic &amp; BT
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            style={{ padding: "4px 10px", fontSize: 12 }}
            onClick={() => {
              void refreshEndpoints();
              setExpanded((v) => !v);
            }}
          >
            {expanded ? "Hide Bluetooth & Sensors" : "Bluetooth & Sensors"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="stack" style={{ marginTop: 12, gap: 10 }}>
          {sensorErr && <div className="alert alert-error" style={{ fontSize: 12, padding: "8px 12px" }}>{sensorErr}</div>}

          <div className="grid-2" style={{ gap: 10 }}>
            {(mode === "input" || mode === "both") && (
              <label className="stack" style={{ gap: 4, fontSize: 12 }}>
                <strong>Microphone Input (Phone / Bluetooth Mic)</strong>
                <select
                  value={selectedIn}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedIn(id);
                    const ep = inputs.find((x) => x.id === id) || null;
                    selectAudioInput(ep);
                  }}
                  style={{ padding: "8px 10px", borderRadius: 10, fontSize: 12.5 }}
                >
                  <option value="">System Default Microphone</option>
                  {inputs.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      [{ep.transport.toUpperCase()}] {ep.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {(mode === "output" || mode === "both") && (
              <label className="stack" style={{ gap: 4, fontSize: 12 }}>
                <strong>Speaker Output (Phone / Bluetooth Speaker)</strong>
                <select
                  value={selectedOut}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedOut(id);
                    const ep = outputs.find((x) => x.id === id) || null;
                    selectAudioOutput(ep);
                  }}
                  style={{ padding: "8px 10px", borderRadius: 10, fontSize: 12.5 }}
                >
                  <option value="">System Default Speaker</option>
                  {outputs.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      [{ep.transport.toUpperCase()}] {ep.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: "6px 12px", fontSize: 12 }}
              disabled={scanningBle}
              onClick={handleConnectBle}
            >
              {scanningBle ? "Scanning BLE Sensors…" : telemetry?.connected ? "Switch BLE Sensor" : "Connect BLE Collar / Sensor"}
            </button>
            {telemetry?.connected && (
              <button
                type="button"
                className="btn ghost"
                style={{ padding: "6px 12px", fontSize: 12 }}
                onClick={handleDisconnectBle}
              >
                Disconnect Sensor
              </button>
            )}
            <button
              type="button"
              className="btn ghost"
              style={{ padding: "6px 12px", fontSize: 12 }}
              onClick={togglePhoneMotion}
            >
              {phoneMotionActive ? "Stop Phone Motion Sensor" : "Enable Phone Motion Sensor"}
            </button>
            <button
              type="button"
              className="btn ghost"
              style={{ padding: "6px 10px", fontSize: 12 }}
              onClick={() => void refreshEndpoints(true)}
            >
              Detect Bluetooth Audio
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: "#475569" }}>
            Pair Bluetooth speakers/headsets in Laptop or Android Bluetooth settings, then select them above. BLE hardware collars/sensors connect via &ldquo;Connect BLE Collar / Sensor&rdquo;.
          </div>

          {bleDevices.length > 0 && (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {bleDevices.map((d) => (
                <button
                  key={d.address}
                  type="button"
                  className="btn ghost"
                  style={{ padding: "5px 10px", fontSize: 12, border: "1px solid rgba(0,0,0,0.15)" }}
                  onClick={() => handleSelectNativeBle(d)}
                >
                  Connect {d.name || "BLE Sensor"} ({d.address.slice(-5)})
                </button>
              ))}
            </div>
          )}

          {telemetry?.rawHex && (
            <div style={{ fontSize: 11.5, color: "#475569" }}>
              Live Telemetry Packet (<code>{telemetry.serviceUuid || "GATT"}</code>): <code>{telemetry.rawHex}</code>
              {typeof telemetry.activityLevel === "number" && ` · Activity: ${telemetry.activityLevel}`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
