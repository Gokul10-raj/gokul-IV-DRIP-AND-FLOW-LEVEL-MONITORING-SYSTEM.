# VenaGuard AI 🩸

A dual-sensor intravenous (IV) drip and flow level monitoring system designed to prevent patient complications and reduce manual monitoring for nursing staff.

![VenaGuard AI Prototype](./assets/venaguard-prototype.jpg)

## 🚀 The Architecture
* **Hardware:** ESP32/Arduino microcontroller interfacing with integrated load cells and IR sensors to continuously track fluid weight and drip rates. The physical prototype includes an LCD, buzzer, and LED indicators for local alerts.
* **Backend:** Real-time data synchronization using Firebase.
* **Frontend:** Cross-platform mobile monitoring application built with React Native and Expo Go.

## 🛠️ Tech Stack
* **C/C++:** Arduino IDE for hardware logic.
* **React Native / Expo:** Mobile application development.
* **Firebase:** Real-time database and backend integration.

## ⚙️ Setup Instructions
### Hardware
1. Flash the code in `/hardware` to the microcontroller.
2. Ensure the load cell and IR sensors are wired and the physical rig is calibrated.

### Mobile App
1. Navigate to `/mobile-app` via your terminal.
2. Run `npm install` to install all dependencies.
3. Add your Firebase configuration details to the environment variables.
4. Run `npx expo start` and scan the QR code with the Expo Go app.

## 🔮 Future Scope
The next phase of VenaGuard AI involves transitioning from a passive monitoring prototype into an active, autonomous flow regulation system utilizing a closed-loop control mechanism.
