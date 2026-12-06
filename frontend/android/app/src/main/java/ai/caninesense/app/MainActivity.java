package ai.caninesense.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_PERMISSIONS = 1001;
    private static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private AudioManager audioManager;
    private BluetoothAdapter bluetoothAdapter;
    private BluetoothLeScanner bleScanner;
    private BluetoothGatt activeGatt;
    private SensorManager sensorManager;
    private Sensor accelSensor;
    private AudioDeviceCallback audioDeviceCallback;
    private BroadcastReceiver btReceiver;
    private boolean isScanningBle = false;
    private boolean phoneSensorsRunning = false;
    private long lastSensorEmitMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION);
            if (accelSensor == null) {
                accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            }
        }
        BluetoothManager btMgr = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        if (btMgr != null) {
            bluetoothAdapter = btMgr.getAdapter();
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            webView.addJavascriptInterface(new CanineNativeBridge(), "CanineNative");
        }

        registerAudioAndBluetoothCallbacks();
        requestRequiredPermissions();
    }

    private String[] requiredPermissions() {
        List<String> perms = new ArrayList<>();
        perms.add(Manifest.permission.RECORD_AUDIO);
        perms.add(Manifest.permission.MODIFY_AUDIO_SETTINGS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            perms.add(Manifest.permission.BLUETOOTH_CONNECT);
            perms.add(Manifest.permission.BLUETOOTH_SCAN);
        } else {
            perms.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        return perms.toArray(new String[0]);
    }

    private void requestRequiredPermissions() {
        List<String> missing = new ArrayList<>();
        for (String perm : requiredPermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                missing.add(perm);
            }
        }
        if (!missing.isEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toArray(new String[0]), REQ_PERMISSIONS);
        }
    }

    private boolean hasBtConnectPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private boolean hasBleScanPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                    == PackageManager.PERMISSION_GRANTED
                    && hasBtConnectPermission();
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void dispatchJsEvent(String eventName, JSONObject detail) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String js = "window.dispatchEvent(new CustomEvent("
                + JSONObject.quote(eventName)
                + ", { detail: "
                + detail.toString()
                + " }));";
        mainHandler.post(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void registerAudioAndBluetoothCallbacks() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioManager != null) {
            audioDeviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                    dispatchJsEvent("caninesense:devices-changed", new JSONObject());
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                    dispatchJsEvent("caninesense:devices-changed", new JSONObject());
                }
            };
            audioManager.registerAudioDeviceCallback(audioDeviceCallback, mainHandler);
        }

        btReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                dispatchJsEvent("caninesense:devices-changed", new JSONObject());
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(BluetoothDevice.ACTION_ACL_CONNECTED);
        filter.addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED);
        filter.addAction(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(btReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(btReceiver, filter);
        }
    }

    private final ScanCallback bleScanCallback = new ScanCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            if (result == null || result.getDevice() == null) return;
            BluetoothDevice dev = result.getDevice();
            String name = hasBtConnectPermission() ? dev.getName() : null;
            if (name == null || name.trim().isEmpty()) {
                if (result.getScanRecord() != null) {
                    name = result.getScanRecord().getDeviceName();
                }
            }
            if (name == null || name.trim().isEmpty()) {
                name = "BLE Sensor";
            }
            try {
                JSONObject obj = new JSONObject();
                obj.put("address", dev.getAddress());
                obj.put("name", name);
                obj.put("rssi", result.getRssi());
                dispatchJsEvent("caninesense:ble-device", obj);
            } catch (Exception ignored) {}
        }
    };

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            String devName = "BLE Sensor";
            try {
                if (hasBtConnectPermission() && gatt.getDevice().getName() != null) {
                    devName = gatt.getDevice().getName();
                }
            } catch (Exception ignored) {}
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("source", "ble");
                    obj.put("deviceName", devName);
                    obj.put("connected", true);
                    dispatchJsEvent("caninesense:sensor-data", obj);
                } catch (Exception ignored) {}
                if (hasBtConnectPermission()) {
                    gatt.discoverServices();
                }
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("source", "ble");
                    obj.put("deviceName", devName);
                    obj.put("connected", false);
                    dispatchJsEvent("caninesense:sensor-data", obj);
                } catch (Exception ignored) {}
                try {
                    gatt.close();
                } catch (Exception ignored) {}
                if (activeGatt == gatt) activeGatt = null;
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (status != BluetoothGatt.GATT_SUCCESS || !hasBtConnectPermission()) return;
            for (BluetoothGattService svc : gatt.getServices()) {
                for (BluetoothGattCharacteristic ch : svc.getCharacteristics()) {
                    int props = ch.getProperties();
                    if ((props & BluetoothGattCharacteristic.PROPERTY_READ) != 0) {
                        gatt.readCharacteristic(ch);
                    }
                    if ((props & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0) {
                        gatt.setCharacteristicNotification(ch, true);
                        BluetoothGattDescriptor desc = ch.getDescriptor(CCCD_UUID);
                        if (desc != null) {
                            desc.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                            gatt.writeDescriptor(desc);
                        }
                    }
                }
            }
        }

        @Override
        public void onCharacteristicRead(BluetoothGatt gatt, BluetoothGattCharacteristic ch, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) {
                emitCharacteristicTelemetry(gatt, ch, ch.getValue());
            }
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic ch) {
            emitCharacteristicTelemetry(gatt, ch, ch.getValue());
        }
    };

    private void emitCharacteristicTelemetry(BluetoothGatt gatt, BluetoothGattCharacteristic ch, byte[] data) {
        if (data == null || data.length == 0) return;
        String devName = "BLE Sensor";
        try {
            if (hasBtConnectPermission() && gatt.getDevice().getName() != null) {
                devName = gatt.getDevice().getName();
            }
        } catch (Exception ignored) {}

        StringBuilder hex = new StringBuilder();
        for (int i = 0; i < data.length; i++) {
            if (i > 0) hex.append(' ');
            hex.append(String.format(Locale.US, "%02x", data[i] & 0xFF));
        }

        String cu = ch.getUuid().toString().toLowerCase(Locale.US);
        String su = ch.getService() != null ? ch.getService().getUuid().toString().toLowerCase(Locale.US) : "";

        try {
            JSONObject obj = new JSONObject();
            obj.put("source", "ble");
            obj.put("deviceName", devName);
            obj.put("connected", true);
            obj.put("serviceUuid", su);
            obj.put("rawHex", hex.toString());

            if (cu.contains("2a37") && data.length >= 2) {
                int flags = data[0] & 0xFF;
                int hr = (flags & 0x01) == 0 ? (data[1] & 0xFF) : ((data[1] & 0xFF) | ((data[2] & 0xFF) << 8));
                obj.put("heartRateBpm", hr);
            } else if (cu.contains("2a19")) {
                obj.put("batteryPct", data[0] & 0xFF);
            } else if (cu.contains("2a6e") && data.length >= 2) {
                short rawT = (short) ((data[0] & 0xFF) | ((data[1] & 0xFF) << 8));
                obj.put("temperatureC", Math.round((rawT / 100.0) * 10.0) / 10.0);
            } else {
                String text = new String(data, StandardCharsets.UTF_8).trim();
                if (text.toLowerCase(Locale.US).contains("hr=")) {
                    for (String part : text.split("[,;\\s]+")) {
                        if (part.toLowerCase(Locale.US).startsWith("hr=")) {
                            obj.put("heartRateBpm", Integer.parseInt(part.substring(3)));
                        } else if (part.toLowerCase(Locale.US).startsWith("act=")) {
                            obj.put("activityLevel", Double.parseDouble(part.substring(4)));
                        } else if (part.toLowerCase(Locale.US).startsWith("temp=")) {
                            obj.put("temperatureC", Double.parseDouble(part.substring(5)));
                        }
                    }
                } else {
                    obj.put("activityLevel", Math.round(((data[0] & 0xFF) / 255.0) * 100.0) / 100.0);
                }
            }
            dispatchJsEvent("caninesense:sensor-data", obj);
        } catch (Exception ignored) {}
    }

    private final SensorEventListener phoneSensorListener = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent event) {
            long now = System.currentTimeMillis();
            if (now - lastSensorEmitMs < 250) return;
            lastSensorEmitMs = now;
            double mag = Math.sqrt(
                    event.values[0] * event.values[0]
                            + event.values[1] * event.values[1]
                            + event.values[2] * event.values[2]
            );
            try {
                JSONObject obj = new JSONObject();
                obj.put("activityLevel", Math.round(mag * 100.0) / 100.0);
                dispatchJsEvent("caninesense:phone-sensor", obj);
            } catch (Exception ignored) {}
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    };

    public class CanineNativeBridge {
        @JavascriptInterface
        public boolean isNativeAndroid() {
            return true;
        }

        @JavascriptInterface
        public void requestPermissions() {
            mainHandler.post(MainActivity.this::requestRequiredPermissions);
        }

        @JavascriptInterface
        public String getPermissionStatus() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("recordAudio", ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
                obj.put("bluetoothConnect", hasBtConnectPermission());
                obj.put("bluetoothScan", hasBleScanPermission());
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public String getAudioDevices() {
            JSONArray arr = new JSONArray();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioManager != null) {
                AudioDeviceInfo[] infos = audioManager.getDevices(AudioManager.GET_DEVICES_ALL);
                for (AudioDeviceInfo info : infos) {
                    int t = info.getType();
                    String transport = "builtin";
                    String kindLabel = "Built-in Audio";
                    if (t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                            || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && (t == AudioDeviceInfo.TYPE_BLE_HEADSET || t == AudioDeviceInfo.TYPE_BLE_SPEAKER))) {
                        transport = "bluetooth";
                        kindLabel = "Bluetooth Audio";
                    } else if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES) {
                        transport = "wired";
                        kindLabel = "Wired Headset";
                    } else if (t == AudioDeviceInfo.TYPE_USB_DEVICE || t == AudioDeviceInfo.TYPE_USB_HEADSET) {
                        transport = "usb";
                        kindLabel = "USB Audio";
                    } else if (t != AudioDeviceInfo.TYPE_BUILTIN_MIC && t != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && t != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
                        continue;
                    }
                    String name = info.getProductName() != null ? info.getProductName().toString().trim() : "";
                    if (name.isEmpty()) name = kindLabel;
                    try {
                        JSONObject item = new JSONObject();
                        item.put("id", info.getId());
                        item.put("label", name);
                        item.put("kind", info.isSource() ? "audioinput" : "audiooutput");
                        item.put("transport", transport);
                        arr.put(item);
                    } catch (Exception ignored) {}
                }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public boolean setAudioRoute(String routeMode, int nativeDeviceId) {
            if (audioManager == null) return false;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    for (AudioDeviceInfo info : audioManager.getAvailableCommunicationDevices()) {
                        if (info.getId() == nativeDeviceId) {
                            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                            return audioManager.setCommunicationDevice(info);
                        }
                    }
                }
                if ("bluetooth_mic".equals(routeMode) || "bluetooth_speaker".equals(routeMode)) {
                    audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    audioManager.startBluetoothSco();
                    audioManager.setBluetoothScoOn(true);
                    audioManager.setSpeakerphoneOn(false);
                    return true;
                }
                audioManager.stopBluetoothSco();
                audioManager.setBluetoothScoOn(false);
                audioManager.setMode(AudioManager.MODE_NORMAL);
                audioManager.setSpeakerphoneOn(true);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void clearAudioRoute() {
            if (audioManager == null) return;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    audioManager.clearCommunicationDevice();
                }
                audioManager.stopBluetoothSco();
                audioManager.setBluetoothScoOn(false);
                audioManager.setMode(AudioManager.MODE_NORMAL);
            } catch (Exception ignored) {}
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public boolean startBleScan() {
            if (bluetoothAdapter == null || !bluetoothAdapter.isEnabled() || !hasBleScanPermission()) {
                return false;
            }
            bleScanner = bluetoothAdapter.getBluetoothLeScanner();
            if (bleScanner == null) return false;
            if (!isScanningBle) {
                isScanningBle = true;
                bleScanner.startScan(bleScanCallback);
            }
            return true;
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public void stopBleScan() {
            if (isScanningBle && bleScanner != null && hasBleScanPermission()) {
                try {
                    bleScanner.stopScan(bleScanCallback);
                } catch (Exception ignored) {}
            }
            isScanningBle = false;
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public boolean connectBleDevice(String address) {
            if (bluetoothAdapter == null || address == null || !hasBtConnectPermission()) {
                return false;
            }
            try {
                stopBleScan();
                if (activeGatt != null) {
                    activeGatt.disconnect();
                    activeGatt.close();
                    activeGatt = null;
                }
                BluetoothDevice device = bluetoothAdapter.getRemoteDevice(address);
                activeGatt = device.connectGatt(MainActivity.this, false, gattCallback);
                return activeGatt != null;
            } catch (Exception e) {
                return false;
            }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public void disconnectBleDevice() {
            if (activeGatt != null && hasBtConnectPermission()) {
                try {
                    activeGatt.disconnect();
                    activeGatt.close();
                } catch (Exception ignored) {}
            }
            activeGatt = null;
        }

        @JavascriptInterface
        public boolean startPhoneSensors() {
            if (sensorManager == null || accelSensor == null) return false;
            if (!phoneSensorsRunning) {
                phoneSensorsRunning = sensorManager.registerListener(phoneSensorListener, accelSensor, SensorManager.SENSOR_DELAY_UI);
            }
            return phoneSensorsRunning;
        }

        @JavascriptInterface
        public void stopPhoneSensors() {
            if (sensorManager != null && phoneSensorsRunning) {
                sensorManager.unregisterListener(phoneSensorListener);
                phoneSensorsRunning = false;
            }
        }
    }

    @SuppressLint("MissingPermission")
    @Override
    public void onDestroy() {
        try {
            if (audioDeviceCallback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioManager != null) {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            }
        } catch (Exception ignored) {}
        try {
            if (btReceiver != null) {
                unregisterReceiver(btReceiver);
            }
        } catch (Exception ignored) {}
        try {
            if (isScanningBle && bleScanner != null && hasBleScanPermission()) {
                bleScanner.stopScan(bleScanCallback);
            }
            if (activeGatt != null && hasBtConnectPermission()) {
                activeGatt.disconnect();
                activeGatt.close();
            }
        } catch (Exception ignored) {}
        try {
            if (sensorManager != null && phoneSensorsRunning) {
                sensorManager.unregisterListener(phoneSensorListener);
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
