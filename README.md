# Projeto Viveiro

Firmware para ESP32 que coleta temperatura e umidade do ar, luminosidade de três câmeras, grava as leituras pela API Node.js/SQLite e permite visualizá-las e exportá-las em CSV.

## Componentes e ligações

O mapa abaixo corresponde ao ESP32 DevKit usado no `main.ino`.

| Componente | ESP32 |
| --- | --- |
| DHT22 (DATA) | GPIO 4 |
| LDR da câmera 1 (saída do divisor de tensão) | GPIO 32 |
| LDR da câmera 2 (saída do divisor de tensão) | GPIO 33 |
| LDR da câmera 3 (saída do divisor de tensão) | GPIO 34 |
| RTC DS3231/DS3232 (SDA) | GPIO 21 |
| RTC DS3231/DS3232 (SCL) | GPIO 22 |
| Relé da câmera 1 (entrada de controle) | GPIO 25 |
| Relé da câmera 2 (entrada de controle) | GPIO 26 |
| Relé da câmera 3 (entrada de controle) | GPIO 27 |

Conecte o GND dos módulos ao GND do ESP32. Alimente os sinais dos LDRs com divisores de tensão que nunca excedam **3,3 V** nos GPIOs. O GPIO 34 é somente entrada, apropriado para leitura analógica. Para um DHT22 sem módulo, use um resistor pull-up de 4,7 kΩ a 10 kΩ entre DATA e 3,3 V. Use um módulo/driver de relé compatível com lógica de 3,3 V; não conecte bobinas de relé diretamente aos GPIOs.

## Diagrama do circuito

O diagrama mostra os pinos usados pelo sketch, os divisores de tensão dos LDRs e as conexões de sinal do RTC e dos módulos de relé.

![Diagrama ilustrado de ligação do ESP32, DHT22, três LDRs, RTC e módulos de relé](docs/circuito-esp32-realista.svg)

Os resistores de 10 kΩ dos divisores e os módulos de relé devem ser compatíveis com o circuito real. Confira as tensões e a pinagem dos módulos antes de energizar.

## Preparar e carregar o Arduino

1. Instale o suporte da Espressif para ESP32 no Arduino IDE e selecione a placa ESP32 DevKit/ESP32 Dev Module e a porta serial correta.
2. Instale as bibliotecas:
   - **DHT sensor library** (Adafruit) e sua dependência **Adafruit Unified Sensor**;
   - **DS3232RTC** (Jack Christensen);
   - **Time** (TimeLib, Paul Stoffregen).
3. Abra `main.ino` e ajuste as configurações no início do arquivo:
   - `WIFI_SSID`: nome da rede Wi-Fi;
   - `WIFI_PASSWORD`: senha da rede;
   - `API_URL`: URL da API conforme a seção seguinte;
   - `intervaloLeituraMinutos`: intervalo entre ciclos de leitura, em minutos;
   - os `#define` dos pinos, caso sua placa ou ligacao seja diferente.
4. Carregue o sketch no ESP32. O Monitor Serial deve estar em **9600 baud**.

O RTC precisa estar conectado e com a hora correta. Se ele não for inicializado, o sketch informa `RTC NAO INICIALIZADO` no Monitor Serial e para a execução.

## Iniciar e conectar a API

Requer Node.js 20.19 ou superior. No PowerShell, a partir da pasta do projeto:

```powershell
cd .\api
npm install
npm start
```

O servidor escuta na porta 3000 em todas as interfaces de rede. No computador que executa a API, abra `http://localhost:3000` para acessar o painel. O endpoint `http://localhost:3000/api/health` deve responder `{"status":"ok"}`.

Para o ESP32, `localhost` **não** funciona: nesse dispositivo, ele apontaria para o próprio ESP32. Descubra o IPv4 do computador na rede local (por exemplo, com `ipconfig`) e configure `API_URL` no `main.ino` com esse endereço:

```cpp
const char* API_URL = "http://192.168.1.25:3000/api/leituras";
```

Substitua `192.168.1.25` pelo IPv4 real do computador. O ESP32 e o computador devem estar conectados à mesma rede Wi-Fi. Se necessário, permita conexões de entrada na porta 3000 no firewall. A API não tem autenticação: mantenha-a na rede local e não a exponha diretamente à internet.

O ESP32 envia um `HTTP POST` com JSON para `/api/leituras` em cada ciclo. Uma resposta HTTP 201 confirma que a leitura foi gravada. Erros de Wi-Fi ou respostas HTTP aparecem no Monitor Serial. O banco SQLite é criado automaticamente em `api/data/viveiro.sqlite`.

## Formato das leituras

Cada registro contém data/hora do RTC, temperatura e umidade do DHT22 e as três leituras analógicas, com identificação do GPIO:

```json
{
  "timestamp": "10/12/2026 16:00:00",
  "temperature_c": 24.5,
  "humidity_percent": 67.2,
  "cameras": [
    { "id": 1, "gpio": 32, "luminosity_adc": 1200 },
    { "id": 2, "gpio": 33, "luminosity_adc": 1800 },
    { "id": 3, "gpio": 34, "luminosity_adc": 2400 }
  ]
}
```

Temperatura e umidade podem ser `null` se o DHT22 não retornar um valor válido. Os valores dos LDRs são leituras ADC de 12 bits, entre 0 e 4095.

## Painel e exportacao

Com a API em execução, abra `http://localhost:3000`. O painel mostra médias, gráficos de temperatura, umidade e luminosidade por câmera, além de uma tabela com as leituras recentes. O botão **Baixar tabela CSV** exporta todos os registros armazenados, não apenas os exibidos no período selecionado.

## Testes da API

```powershell
cd .\api
npm test
```

Instruções detalhadas da API e dos endpoints estão em [`api/README.md`](./api/README.md).
