# API e painel do Viveiro

Servidor Node.js com SQLite que recebe as leituras do ESP32 e oferece um painel web.

## Executar

Requer Node.js 20.19 ou superior.

```powershell
cd api
npm install
npm start
```

O painel fica em `http://localhost:3000`. O banco é criado automaticamente em `api/data/viveiro.sqlite`. Para trocar a porta, defina a variável de ambiente `PORT`.

O ESP32 deve usar a URL `http://IP_DO_COMPUTADOR:3000/api/leituras`, com computador e ESP32 conectados à mesma rede. Configure o IP local do computador em `API_URL` no sketch. Libere a porta 3000 no firewall se necessário. Não exponha esta API sem autenticação à internet.

## Endpoint

`POST /api/leituras` recebe JSON no formato enviado pelo sketch:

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

Temperatura e umidade aceitam `null` quando o sensor não retorna uma leitura válida. Cada envio e suas três câmeras são gravados em uma transação SQLite.

`GET /api/leituras?limit=200` retorna as leituras mais recentes. O limite máximo é 1000. `GET /api/health` verifica se a API está disponível.

`GET /api/leituras.csv` baixa todos os registros em CSV, com uma linha por leitura e colunas separadas para cada GPIO e luminosidade das câmeras. O arquivo usa UTF-8 e `;` como separador para facilitar a abertura em planilhas configuradas para português.

## Testes

```powershell
npm test
```
