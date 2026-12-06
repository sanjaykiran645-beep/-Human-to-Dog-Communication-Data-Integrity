/**
 * Unified Web + Android Hardware, Bluetooth Audio & BLE/Phone Sensor Bridge.
 * - Routes microphone capture & speaker playback across Phone, Wired, USB, and Bluetooth (A2DP/HFP/BLE).
 * - Connects to standard & custom BLE canine sensors (Heart Rate, Battery, Temp, Nordic UART, Custom GATT)
 *   via native Android Bridge (`window.CanineNative`) or Web Bluetooth (`navigator.bluetooth`).
 * - Unlocks WebView/mobile audio playback synchronously on user gesture.
 */

export interface AudioEndpoint {
  id: string;
  label: string;
  kind: "audioinput" | "audiooutput";
  transport: "bluetooth" | "wired" | "usb" | "builtin";
  nativeDeviceId?: number;
}

export interface BleDeviceInfo {
  address: string;
  name: string;
  rssi?: number;
}

export interface SensorTelemetry {
  source: "ble" | "phone";
  deviceName: string;
  connected: boolean;
  heartRateBpm?: number | null;
  batteryPct?: number | null;
  temperatureC?: number | null;
  activityLevel?: number | null;
  barkTrigger?: boolean;
  rawHex?: string;
  serviceUuid?: string;
  updatedAt: number;
}

export interface CanineNativeBridgeApi {
  isNativeAndroid?: () => boolean;
  getPermissionStatus?: () => string;
  requestPermissions?: () => void;
  getAudioDevices?: () => string;
  setAudioRoute?: (routeMode: string, nativeDeviceId: number) => boolean;
  clearAudioRoute?: () => void;
  startBleScan?: () => boolean;
  stopBleScan?: () => void;
  connectBleDevice?: (address: string) => boolean;
  disconnectBleDevice?: () => void;
  startPhoneSensors?: () => boolean;
  stopPhoneSensors?: () => void;
}

declare global {
  interface Window {
    CanineNative?: CanineNativeBridgeApi;
  }
}

const STORAGE_INPUT_ID = "cs_audio_input_id";
const STORAGE_OUTPUT_ID = "cs_audio_output_id";

let sharedAudioCtx: AudioContext | null = null;
let activeOutputSinkId = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_OUTPUT_ID) || "" : "";
let activeInputDeviceId = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_INPUT_ID) || "" : "";

export function isNativeAndroid(): boolean {
  return typeof window !== "undefined" && Boolean(window.CanineNative?.isNativeAndroid?.());
}

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Call synchronously inside a click/tap handler before async fetch/decode so Android WebView
 * and mobile browsers preserve user-gesture activation for audio playback.
 */
export function unlockAudioPlayback(audioEl?: HTMLAudioElement | null): void {
  try {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (ctx) {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    /* ignore */
  }
  if (audioEl) {
    try {
      audioEl.muted = false;
      audioEl.volume = 1.0;
    } catch {
      /* ignore */
    }
  }
}

export async function applyAudioOutputSink(el: HTMLAudioElement | null): Promise<void> {
  if (!el) return;
  const sinkId = getSelectedOutputId();
  if (!sinkId || sinkId.startsWith("native:")) return;
  const withSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof withSink.setSinkId === "function") {
    try {
      await withSink.setSinkId(sinkId);
    } catch {
      /* browser/WebView may deny setSinkId without explicit output permission */
    }
  }
}

export function getSelectedInputId(): string {
  return activeInputDeviceId;
}

export function getSelectedOutputId(): string {
  return activeOutputSinkId;
}

function classifyTransport(label: string): "bluetooth" | "wired" | "usb" | "builtin" {
  const low = label.toLowerCase();
  if (
    low.includes("bluetooth") ||
    low.includes("bt ") ||
    low.includes("a2dp") ||
    low.includes("sco") ||
    low.includes("hfp") ||
    low.includes("airpods") ||
    low.includes("buds") ||
    low.includes("headset") ||
    low.includes("ble")
  ) {
    return "bluetooth";
  }
  if (low.includes("usb")) return "usb";
  if (low.includes("wired") || low.includes("headphone") || low.includes("aux")) return "wired";
  return "builtin";
}

export async function unlockWebAudioDevices(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return false;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

export async function listAudioEndpoints(): Promise<{ inputs: AudioEndpoint[]; outputs: AudioEndpoint[] }> {
  const inputs: AudioEndpoint[] = [];
  const outputs: AudioEndpoint[] = [];
  const seenIn = new Set<string>();
  const seenOut = new Set<string>();

  if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      let inIdx = 1;
      let outIdx = 1;
      for (const d of devs) {
        if (d.kind === "audioinput") {
          const label = d.label || `Microphone ${inIdx++}`;
          if (!seenIn.has(d.deviceId)) {
            seenIn.add(d.deviceId);
            inputs.push({
              id: d.deviceId,
              label,
              kind: "audioinput",
              transport: classifyTransport(label),
            });
          }
        } else if (d.kind === "audiooutput") {
          const label = d.label || `Speaker ${outIdx++}`;
          if (!seenOut.has(d.deviceId)) {
            seenOut.add(d.deviceId);
            outputs.push({
              id: d.deviceId,
              label,
              kind: "audiooutput",
              transport: classifyTransport(label),
            });
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (typeof window !== "undefined" && window.CanineNative?.getAudioDevices) {
    try {
      const raw = window.CanineNative.getAudioDevices();
      const parsed = JSON.parse(raw || "[]") as Array<{
        id: number;
        label: string;
        kind: "audioinput" | "audiooutput";
        transport: "bluetooth" | "wired" | "usb" | "builtin";
      }>;
      for (const nd of parsed) {
        const key = `native:${nd.id}`;
        const ep: AudioEndpoint = {
          id: key,
          label: nd.label,
          kind: nd.kind,
          transport: nd.transport || classifyTransport(nd.label),
          nativeDeviceId: nd.id,
        };
        if (nd.kind === "audioinput") {
          inputs.unshift(ep);
        } else {
          outputs.unshift(ep);
        }
      }
    } catch {
      /* ignore */
    }
  }

  return { inputs, outputs };
}

export function selectAudioInput(endpoint: AudioEndpoint | null): void {
  activeInputDeviceId = endpoint?.id || "";
  if (typeof localStorage !== "undefined") {
    if (activeInputDeviceId) localStorage.setItem(STORAGE_INPUT_ID, activeInputDeviceId);
    else localStorage.removeItem(STORAGE_INPUT_ID);
  }
  if (window.CanineNative?.setAudioRoute && endpoint?.nativeDeviceId !== undefined) {
    window.CanineNative.setAudioRoute(endpoint.transport === "bluetooth" ? "bluetooth_mic" : "builtin_mic", endpoint.nativeDeviceId);
  }
}

export function selectAudioOutput(endpoint: AudioEndpoint | null): void {
  activeOutputSinkId = endpoint?.id || "";
  if (typeof localStorage !== "undefined") {
    if (activeOutputSinkId) localStorage.setItem(STORAGE_OUTPUT_ID, activeOutputSinkId);
    else localStorage.removeItem(STORAGE_OUTPUT_ID);
  }
  if (window.CanineNative?.setAudioRoute && endpoint?.nativeDeviceId !== undefined) {
    window.CanineNative.setAudioRoute(endpoint.transport === "bluetooth" ? "bluetooth_speaker" : "speaker", endpoint.nativeDeviceId);
  } else if (window.CanineNative?.clearAudioRoute && !endpoint) {
    window.CanineNative.clearAudioRoute();
  }
}

export function buildMicrophoneConstraints(rawCanineFidelity = true): MediaStreamConstraints {
  const inputId = getSelectedInputId();
  const baseAudio: MediaTrackConstraints = rawCanineFidelity
    ? {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      }
    : {};
  if (inputId && !inputId.startsWith("native:") && inputId !== "default") {
    baseAudio.deviceId = { ideal: inputId };
  }
  return { audio: Object.keys(baseAudio).length ? baseAudio : true };
}

/**
 * Connect to a Bluetooth Low Energy (BLE) canine or external hardware sensor via Web Bluetooth
 * when running in desktop/mobile Chrome (outside the native Android container).
 */
export async function connectWebBluetoothSensor(
  onTelemetry: (data: SensorTelemetry) => void,
): Promise<{ disconnect: () => void; deviceName: string }> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: {
        acceptAllDevices?: boolean;
        optionalServices?: string[];
      }) => Promise<{
        name?: string;
        gatt?: {
          connect: () => Promise<{
            disconnect: () => void;
            getPrimaryServices: () => Promise<Array<{
              uuid: string;
              getCharacteristics: () => Promise<Array<{
                uuid: string;
                properties: { notify?: boolean; read?: boolean };
                startNotifications: () => Promise<void>;
                readValue: () => Promise<DataView>;
                addEventListener: (ev: string, cb: (e: Event) => void) => void;
              }>>;
            }>>;
          }>;
        };
      }>;
    };
  };

  if (!nav.bluetooth) {
    throw new Error("Web Bluetooth is not available in this browser. Use the Android app or Chrome on Android/Desktop.");
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      "generic_access",
      "generic_attribute",
      "heart_rate",
      "battery_service",
      "environmental_sensing",
      "device_information",
      "health_thermometer",
      "running_speed_and_cadence",
      "cycling_speed_and_cadence",
      "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (common custom sensors)
      "0000ffe0-0000-1000-8000-00805f9b34fb", // HM-10 / BLE serial sensor module
    ],
  });

  const server = await device.gatt?.connect();
  if (!server) {
    throw new Error("Could not connect to BLE GATT server on selected sensor.");
  }
  const deviceName = device.name || "Bluetooth Sensor";
  const services = await server.getPrimaryServices();

  const parseAndEmit = (svcUuid: string, charUuid: string, dv: DataView) => {
    const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
    const telemetry: SensorTelemetry = {
      source: "ble",
      deviceName,
      connected: true,
      serviceUuid: svcUuid,
      rawHex: hex,
      updatedAt: Date.now(),
    };
    const cu = charUuid.toLowerCase();
    if (cu.includes("2a37") && bytes.length >= 2) {
      // Heart Rate Measurement (0x2A37)
      const flags = bytes[0];
      telemetry.heartRateBpm = (flags & 0x01) === 0 ? bytes[1] : dv.getUint16(1, true);
    } else if (cu.includes("2a19") && bytes.length >= 1) {
      // Battery Level (0x2A19)
      telemetry.batteryPct = bytes[0];
    } else if (cu.includes("2a6e") && bytes.length >= 2) {
      // Temperature (0x2A6E, 0.01 deg C)
      telemetry.temperatureC = Number((dv.getInt16(0, true) / 100).toFixed(1));
    } else if (bytes.length >= 1) {
      // Generic / UART sensor packet: parse UTF-8 key=value or numeric activity byte
      const text = new TextDecoder().decode(bytes).trim();
      const hrMatch = text.match(/hr[:=](\d+)/i);
      const actMatch = text.match(/act[:=](\d+(?:\.\d+)?)/i);
      const tempMatch = text.match(/temp[:=](\d+(?:\.\d+)?)/i);
      if (hrMatch) telemetry.heartRateBpm = Number(hrMatch[1]);
      if (actMatch) telemetry.activityLevel = Number(actMatch[1]);
      if (tempMatch) telemetry.temperatureC = Number(tempMatch[1]);
      if (!hrMatch && !actMatch && !tempMatch) {
        telemetry.activityLevel = Number((bytes[0] / 255).toFixed(2));
      }
    }
    onTelemetry(telemetry);
  };

  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.read) {
          try {
            const val = await ch.readValue();
            parseAndEmit(svc.uuid, ch.uuid, val);
          } catch {
            /* ignore unreadable characteristic */
          }
        }
        if (ch.properties.notify) {
          try {
            await ch.startNotifications();
            ch.addEventListener("characteristicvaluechanged", (ev: Event) => {
              const target = ev.target as { value?: DataView } | null;
              if (target?.value) parseAndEmit(svc.uuid, ch.uuid, target.value);
            });
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore inaccessible service */
    }
  }

  onTelemetry({
    source: "ble",
    deviceName,
    connected: true,
    updatedAt: Date.now(),
  });

  return {
    deviceName,
    disconnect: () => {
      try {
        server.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}
