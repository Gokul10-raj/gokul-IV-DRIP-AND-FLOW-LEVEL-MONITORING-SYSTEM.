#include <WiFi.h>
#include <Firebase_ESP_Client.h>
#include "HX711.h"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

// ====== SMART SETUP LIBRARIES ======
#include <WiFiManager.h>
#include <Preferences.h>

// Provide the token generation process info.
#include "addons/TokenHelper.h"
// Provide the RTDB payload printing info and other helper functions.
#include "addons/RTDBHelper.h"

// ====== TINYML AI SETUP ======
#include <EloquentTinyML.h>
#include <eloquent_tinyml/tensorflow.h> 
#include "advanced_iv_model.h"

#define NUMBER_OF_INPUTS 3   
#define NUMBER_OF_OUTPUTS 4  
#define TENSOR_ARENA_SIZE 4 * 1024 
Eloquent::TinyML::TensorFlow::TensorFlow<NUMBER_OF_INPUTS, NUMBER_OF_OUTPUTS, TENSOR_ARENA_SIZE> tfModel;

// ====== FIREBASE CONFIG ======
#define API_KEY "AIzaSyAiBDKaHkiYghHJlZg3jaRLHabG4oTkEn8" 
#define DATABASE_URL "https://smart-iv-monitor-5e6f2-default-rtdb.firebaseio.com/"

FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig config;
bool signupOK = false;

// ====== DEVICE MEMORY & PATH ======
Preferences preferences;
String bedID;
String dbPath; 

// ====== PIN DEFINITIONS ======
#define HX711_DT_PIN 32
#define HX711_SCK_PIN 33
#define IR_PIN 25
#define BUZZER_PIN 26
#define LED_PIN 27
#define BUZZER_CHANNEL 0

// ====== OLED CONFIG ======
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

// ====== PARAMETERS ======
const float ml_per_drop = 0.05;          
float initialVolumeMl = 80.0;            

HX711 scale;

// ====== VARIABLES ======
volatile unsigned long lastDropMicros = 0;
volatile unsigned long dropCount = 0;
unsigned long lastDisplayUpdate = 0;
unsigned long lastFirebaseUpdate = 0;
const unsigned long DISPLAY_INTERVAL_MS = 1000;

// NOTICE: simulatedVolume has been deleted. We use REAL weight now!
unsigned long lastFlowUpdate = 0;
float lastDPM = 0;

float dpmHistory[12] = {0,0,0,0,0,0,0,0,0,0,0,0}; 
int historyIndex = 0;
String aiStatusText = "Initializing...";
int aiPredictedClass = 0;
float currentML = 0; // Added to hold the real load cell value globally

void toneESP(int pin, int frequency, int duration = 0) { 
  ledcWriteTone(BUZZER_CHANNEL, frequency);
  if (duration > 0) {
    delay(duration);
    ledcWriteTone(BUZZER_CHANNEL, 0);
  }
}

void noToneESP(int pin) { 
  ledcWriteTone(BUZZER_CHANNEL, 0); 
}

void IRAM_ATTR IR_ISR() {
  unsigned long now = micros();
  if (now - lastDropMicros > 8000UL) { 
    lastDropMicros = now;
    dropCount++;
  }
}

float computeDPM() {
  static unsigned long lastCount = 0;
  static unsigned long lastTime = 0;
  unsigned long now = millis();
  unsigned long deltaCount = dropCount - lastCount;
  unsigned long deltaTime = now - lastTime;

  if (deltaTime == 0) return lastDPM;

  float dpm = (deltaCount * 60000.0) / deltaTime; 
  lastCount = dropCount;
  lastTime = now;
  lastDPM = dpm;
  return dpm;
}

// ====== MAIN SENSOR, AI & FIREBASE LOGIC ======
void processSensorsAndAI() {
  // --- 1. CHECK FOR REMOTE BAG RESET COMMAND ---
  if (Firebase.ready() && signupOK) {
    if (Firebase.RTDB.getInt(&fbdo, dbPath + "/command_newBagVolume")) {
      int newVol = fbdo.intData();
      if (newVol > 0) {
        initialVolumeMl = (float)newVol;
        
        // Reset flow tracking, but NOT volume! Volume is real weight now.
        dropCount = 0;
        lastDPM = 0;
        for(int i=0; i<12; i++) dpmHistory[i] = 0;
        
        Firebase.RTDB.setInt(&fbdo, dbPath + "/command_newBagVolume", 0);
        Serial.printf("🚨 BAG REMOTELY RESET TO %d mL\n", newVol);
        
        digitalWrite(LED_PIN, HIGH);
        delay(200);
        digitalWrite(LED_PIN, LOW);
      }
    }
  }

  // --- 2. THE HARDWARE FIX: REAL LOAD CELL WEIGHT ---
  // Take 3 readings and average them for a stable weight
  float currentWeightGrams = scale.get_units(3); 
  
  // Prevent negative UI glitches if the bag is removed
  if (currentWeightGrams < 0) currentWeightGrams = 0; 

  // Medical Standard: 1 Gram of Normal Saline = 1 mL of fluid
  currentML = currentWeightGrams;
  
  // Prevent the UI from showing over 100% if the plastic bag weighs 10g extra
  if (currentML > initialVolumeMl) currentML = initialVolumeMl;


  // --- 3. FLOW RATE & AI MATH ---
  float dpm = computeDPM();
  unsigned long now = millis();
  
  // Update the timer for drop logic
  if (now - lastFlowUpdate >= 1000) { 
    lastFlowUpdate = now;
  }

  float percent = constrain((currentML / initialVolumeMl) * 100.0, 0.0, 100.0);
  float timeMin = (dpm > 0.1) ? (currentML / (dpm * ml_per_drop)) : -1.0;

  float oldDPM = dpmHistory[historyIndex];
  float drip_rate_trend = dpm - oldDPM;
  dpmHistory[historyIndex] = dpm; 
  historyIndex = (historyIndex + 1) % 12; 

  float input_array[3] = { dpm / 100.0, drip_rate_trend / 20.0, percent / 100.0 };
  float output_array[4];
  
  tfModel.predict(input_array, output_array);
  aiPredictedClass = tfModel.probaToClass(output_array);

  if (aiPredictedClass == 0) {
      aiStatusText = "NORMAL OPERATION";
      digitalWrite(LED_PIN, LOW);
      noToneESP(BUZZER_PIN);
  } else if (aiPredictedClass == 1) {
      aiStatusText = "WARN: FLOW DEGRADING";
      digitalWrite(LED_PIN, HIGH); 
  } else if (aiPredictedClass == 2) {
      aiStatusText = "WARN: LOW VOLUME";
      digitalWrite(LED_PIN, HIGH);
      toneESP(BUZZER_PIN, 2000, 300); 
  } else if (aiPredictedClass == 3) {
      aiStatusText = "CRITICAL: EMPTY/STOPPED";
      digitalWrite(LED_PIN, HIGH);
      toneESP(BUZZER_PIN, 2000); 
  }

  // --- 4. BATCH SEND TO FIREBASE ---
  if (Firebase.ready() && signupOK) {
    FirebaseJson payload;
    payload.set("currentVolume_mL", currentML); // Sending the REAL weight!
    payload.set("flowRate_DPM", dpm);
    payload.set("timeRemaining_min", timeMin > 0 ? timeMin : -1.0);
    payload.set("volumePercent", percent);
    payload.set("alertLevel", aiPredictedClass);
    payload.set("aiStatus", aiStatusText);
    payload.set("flowTrend", drip_rate_trend); 
    payload.set("totalBagVolume_mL", initialVolumeMl); 

    // --- NEW: SEND FLOW HISTORY FOR SPARKLINE ---
    FirebaseJsonArray historyArray;
    for(int i=0; i<12; i++) {
      // Unroll the circular buffer starting from the oldest data point
      int idx = (historyIndex + i) % 12;
      historyArray.add(dpmHistory[idx]);
    }
    payload.set("flowHistory", historyArray);

    // One massive, optimized network push
    Firebase.RTDB.updateNode(&fbdo, dbPath, &payload);
  }
}

void updateDisplay() {
  float dpm = lastDPM;
  float percent = constrain((currentML / initialVolumeMl) * 100.0, 0.0, 100.0);

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.print("Bed ");
  display.print(bedID);
  display.print(" Monitor");
  display.setCursor(0, 12);
  display.printf("Vol: %.1fmL (%.0f%%)", currentML, percent);
  display.setCursor(0, 24);
  display.printf("Flow: %.1fdpm", dpm);
  display.setCursor(0, 38);
  display.print("AI: ");
  display.setCursor(0, 48);
  display.print(aiStatusText);
  display.display();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(IR_PIN, INPUT_PULLUP);
  
  ledcSetup(BUZZER_CHANNEL, 2000, 8);
  ledcAttachPin(BUZZER_PIN, BUZZER_CHANNEL);

  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED init failed!");
  }

  tfModel.begin(advanced_iv_model_tflite);
  scale.begin(HX711_DT_PIN, HX711_SCK_PIN);
  scale.set_scale(-7050.0); // Make sure this matches your physical calibration!
  scale.tare(); // Zero out the scale on startup

  attachInterrupt(digitalPinToInterrupt(IR_PIN), IR_ISR, FALLING);

 // ====== 1. OPEN DEVICE MEMORY ======
  preferences.begin("iv_app", false);
  
  String wardID = preferences.getString("wardID", "icu_a"); 
  bedID = preferences.getString("bedNum", "101"); 

  // ====== 2. SETUP WIFI MANAGER ======
  WiFiManager wm;
  
  // NOTE: This is intentionally commented out for production!
  //wm.resetSettings(); 

  // --- NEW: INJECT CUSTOM HTML/CSS TO BEAUTIFY THE WEB PAGE ---
  String customCSS = "<style>"
                     "body { background-color: #1E293B; color: #F8FAFC; font-family: sans-serif; text-align: center; }"
                     "button { background-color: #2563EB; color: white; border-radius: 12px; padding: 14px; font-size: 16px; font-weight: bold; border: none; width: 100%; margin-top: 10px; cursor: pointer; }"
                     "input { border-radius: 8px; border: none; padding: 12px; font-size: 16px; width: 100%; margin-bottom: 15px; color: #0F172A; text-align: center; }"
                     ".wrap { padding: 20px; max-width: 400px; margin: auto; }"
                     "h1 { font-size: 24px; margin-bottom: 5px; }"
                     "h3 { color: #94A3B8; font-size: 14px; margin-bottom: 25px; }"
                     "</style>"
                     "<h1>KIT Multi-Specialty</h1>"
                     "<h3>Smart IV Stand Provisioning</h3>";
  
  wm.setCustomHeadElement(customCSS.c_str());

  // Add the Ward field (e.g., icu_a, general_1)
  WiFiManagerParameter custom_ward("wardID", "Target Ward (e.g. icu_a)", wardID.c_str(), 20);
  wm.addParameter(&custom_ward);

  // Add the Bed Number field (e.g., 102)
  WiFiManagerParameter custom_bed("bedNum", "Target Bed Number (e.g. 102)", bedID.c_str(), 10);
  wm.addParameter(&custom_bed);

  display.clearDisplay();
  display.setCursor(0, 10);
  display.println("Waiting for Setup...");
  display.setCursor(0, 30);
  display.println("Connect Phone to WiFi:");
  display.setCursor(0, 45);
  display.println("--> Smart_IV_Setup");
  display.display();

  if (!wm.autoConnect("Smart_IV_Setup")) {
    Serial.println("Failed to connect. Rebooting...");
    ESP.restart();
  }

  // ====== 3. BULLETPROOF SAVING ======
  String tempWard = String(custom_ward.getValue());
  String tempBed = String(custom_bed.getValue());

  tempWard.trim();
  tempBed.trim();
  tempWard.toLowerCase(); 

  if (tempWard.length() > 0) {
    wardID = tempWard;
    preferences.putString("wardID", wardID);
  }
  if (tempBed.length() > 0) {
    bedID = tempBed;
    preferences.putString("bedNum", bedID);
  }

  dbPath = "wards/" + wardID + "/bed_" + bedID;

  Serial.println("\nWiFi connected!");
  Serial.print("Assigned to: ");
  Serial.println(dbPath);

  display.clearDisplay();
  display.setCursor(0, 20);
  display.println("WiFi Connected!");
  display.setCursor(0, 40);
  display.print("Provisioned: Bed ");
  display.print(bedID);
  display.display();
  delay(2000);

  // --- FIREBASE SETUP ---
  config.api_key = API_KEY;
  config.database_url = DATABASE_URL;
  if (Firebase.signUp(&config, &auth, "", "")) {
    Serial.println("Firebase Auth Success");
    signupOK = true;
  }
  config.token_status_callback = tokenStatusCallback; 
  Firebase.begin(&config, &auth);
  Firebase.reconnectWiFi(true);

  // --- PUSH THE EXACT TIMESTAMP TO FIREBASE ---
  if (Firebase.ready() && signupOK) {
    Firebase.RTDB.setTimestamp(&fbdo, dbPath + "/connectedAt");
  }

  digitalWrite(LED_PIN, HIGH);
  toneESP(BUZZER_PIN, 1500, 200);
  digitalWrite(LED_PIN, LOW);
}

void loop() {
  unsigned long currentMillis = millis();
  
  if (currentMillis - lastDisplayUpdate >= DISPLAY_INTERVAL_MS) {
    lastDisplayUpdate = currentMillis;
    updateDisplay();
  }

  if (currentMillis - lastFirebaseUpdate >= 5000) {
    lastFirebaseUpdate = currentMillis;
    processSensorsAndAI();
  }
}