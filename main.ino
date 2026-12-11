
#include <DHT.h>
#include <Wire.h>
#include <DS3232RTC.h>
#include <TimeLib.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <math.h>

#define DHTTYPE DHT22

// RTC DS3231/DS3232 conectado por I2C.
DS3232RTC time;

// Configure estas credenciais com os dados da rede Wi-Fi do viveiro.
const char* WIFI_SSID = "SEU_WIFI";
const char* WIFI_PASSWORD = "SUA_SENHA";
// Troque localhost pelo IPv4 do computador que executa a API.
// No ESP32, localhost aponta para o próprio ESP32, não para o computador.
const char* API_URL = "http://localhost:3000/api/leituras";

// Quantidade de amostras usadas para calcular a mediana de cada sensor.
#define PRECISAO 5

// Faz uma leitura logo ao iniciar e repete neste intervalo, em minutos.
unsigned long intervaloLeituraMinutos = 1; // Altere para definir o intervalo entre leituras
unsigned long ultimaLeitura = 0;
bool primeiraLeitura = true;

// Pinos para ESP32 DevKit: LDRs nos canais ADC1 e relés em GPIOs de saída.
#define DHTPIN 4 // GPIO do sensor de temperatura e umidade
#define LDRPIN1 32 // ADC1, camera 1
#define LDRPIN2 33 // ADC1, camera 2
#define LDRPIN3 34 // ADC1, camera 3 (somente entrada)
#define RELEPIN1 25 // GPIO do rele da camera 1
#define RELEPIN2 26 // GPIO do rele da camera 2
#define RELEPIN3 27 // GPIO do rele da camera 3

DHT dht(DHTPIN, DHTTYPE);

double calcularMediana(double valores[], int tamanho)
{
    // Ordena as amostras para selecionar o valor central.
    for (int i = 0; i < tamanho - 1; i++){
        for (int j = 0; j < tamanho - i - 1; j++){
            if (valores[j] > valores[j + 1]){
                double temp = valores[j];
                valores[j] = valores[j + 1];
                valores[j + 1] = temp;
            }
        }
    }

    // Para uma quantidade par, calcula a média dos dois valores centrais.
    if (tamanho % 2 == 0)
        return (valores[tamanho / 2 - 1] + valores[tamanho / 2]) / 2.0;
    
    return valores[tamanho / 2];
}

// Lê o DHT22 várias vezes e retorna a mediana da temperatura.
double obterTemperatura()
{
    double leituras[PRECISAO];
    for (int i = 0; i < PRECISAO; i++){
        leituras[i] = dht.readTemperature();
        delay(200);
    }
    return calcularMediana(leituras, PRECISAO);
}


// Lê o DHT22 várias vezes e retorna a mediana da umidade.
double obterUmidade()
{
    double leituras[PRECISAO];
    for (int i = 0; i < PRECISAO; i++){
        leituras[i] = dht.readHumidity();
        delay(200);
    }
    return calcularMediana(leituras, PRECISAO);
}

// Lê o canal ADC associado a uma câmera e retorna a mediana.
int obterLuminosidade(int camara)
{
    double leituras[PRECISAO];
    for (int i = 0; i < PRECISAO; i++){
        leituras[i] = analogRead(camara); // LDRPIN1, LDRPIN2, LDRPIN3 podem ser usados conforme necessário
        delay(200);
    }
    return (int)calcularMediana(leituras, PRECISAO);
}


// Formata a data/hora do RTC para incluir no registro enviado à API.
String getTime(time_t data) {
  return String(day(data)) + "/" +
         String(month(data)) + "/" +
         String(year(data)) + " " +
         String(hour(data)) + ":" +
         String(minute(data)) + ":" +
         String(second(data));
}

// Converte valores inválidos do DHT em null, mantendo o JSON válido.
String numeroJson(double valor) {
    if (isnan(valor) || isinf(valor)) {
        return "null";
    }
    return String(valor, 2);
}

// Conecta à rede, monta o JSON das três câmeras e envia HTTP POST para a API.
bool enviarDados(time_t instante, double temperatura, double umidade,
                 int luminosidadeCm1, int luminosidadeCm2, int luminosidadeCm3) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("Wi-Fi desconectado; tentando reconectar...");
        WiFi.reconnect();

        unsigned long inicioTentativa = millis();
        while (WiFi.status() != WL_CONNECTED &&
               millis() - inicioTentativa < 10000UL) {
            delay(250);
        }
    }

    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("Falha no envio: Wi-Fi indisponivel.");
        return false;
    }

    // Os nomes dos campos devem corresponder ao contrato da API em api/server.js.
    String payload;
    payload.reserve(256);
    payload = "{\"timestamp\":\"";
    payload += getTime(instante);
    payload += "\",\"temperature_c\":";
    payload += numeroJson(temperatura);
    payload += ",\"humidity_percent\":";
    payload += numeroJson(umidade);
    payload += ",\"cameras\":[";
    payload += "{\"id\":1,\"gpio\":";
    payload += String(LDRPIN1);
    payload += ",\"luminosity_adc\":";
    payload += String(luminosidadeCm1);
    payload += "},{\"id\":2,\"gpio\":";
    payload += String(LDRPIN2);
    payload += ",\"luminosity_adc\":";
    payload += String(luminosidadeCm2);
    payload += "},{\"id\":3,\"gpio\":";
    payload += String(LDRPIN3);
    payload += ",\"luminosity_adc\":";
    payload += String(luminosidadeCm3);
    payload += "}]}";

    WiFiClient cliente;
    HTTPClient http;
    if (!http.begin(cliente, API_URL)) {
        Serial.println("Falha ao iniciar requisicao HTTP.");
        return false;
    }

    http.addHeader("Content-Type", "application/json");
    int codigoHttp = http.POST(payload);
    bool sucesso = codigoHttp >= 200 && codigoHttp < 300;

    if (codigoHttp > 0) {
        Serial.print("Resposta HTTP: ");
        Serial.println(codigoHttp);
        if (!sucesso) {
            Serial.println(http.getString());
        }
    } else {
        Serial.print("Falha no envio HTTP: ");
        Serial.println(http.errorToString(codigoHttp));
    }

    http.end();
    return sucesso;
}


void setup()
{
    Serial.begin(9600);
    dht.begin();
    Wire.begin(21, 22); // SDA e SCL padrão do ESP32 DevKit.

    pinMode(DHTPIN, INPUT);

    // O ADC do ESP32 usa 12 bits: valores entre 0 e 4095.
    analogReadResolution(12);

    pinMode(RELEPIN1, OUTPUT);
    pinMode(RELEPIN2, OUTPUT);
    pinMode(RELEPIN3, OUTPUT);

    // Inicia a conexão Wi-Fi sem bloquear o setup enquanto conecta.
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    // Inicia o RTC e usa sua hora como fonte de tempo do TimeLib.
    time.begin();
    setSyncProvider([]() { return time.get(); });
    if (timeStatus() != timeSet) {
        Serial.println("RTC NAO INICIALIZADO");
        while (1);
    }
    delay(100);    
}

void loop()
{
    unsigned long agoraMs = millis();
    unsigned long intervaloLeituraMs = intervaloLeituraMinutos * 60UL * 1000UL;
    // A subtração de millis() permite controlar o intervalo sem delay longo.
    if (primeiraLeitura || agoraMs - ultimaLeitura >= intervaloLeituraMs) {
        primeiraLeitura = false;
        ultimaLeitura = agoraMs;

        time_t agora = time.get();
        // Registra no Serial a hora e as leituras feitas neste ciclo.
        Serial.print("Data e Hora: ");
        Serial.println(getTime(agora));

        double temperatura = obterTemperatura();
        double umidade = obterUmidade();
        int luminosidade_cm1 = obterLuminosidade(LDRPIN1);
        int luminosidade_cm2 = obterLuminosidade(LDRPIN2);
        int luminosidade_cm3 = obterLuminosidade(LDRPIN3);


        Serial.print("Temperatura (mediana): ");
        Serial.print(temperatura);
        Serial.println(" °C");

        Serial.print("Umidade (mediana): ");
        Serial.print(umidade);
        Serial.println(" %");

        Serial.print("Luminosidade Camara 1 (mediana): ");
        Serial.println(luminosidade_cm1);
        Serial.print("Luminosidade Camara 2 (mediana): ");
        Serial.println(luminosidade_cm2);
        Serial.print("Luminosidade Camara 3 (mediana): ");
        Serial.println(luminosidade_cm3);

        enviarDados(agora, temperatura, umidade,
                    luminosidade_cm1, luminosidade_cm2, luminosidade_cm3);

    }

}