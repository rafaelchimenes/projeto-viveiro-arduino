const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { createApp, initializeDatabase } = require("../server");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "viveiro-api-test-"));
const database = initializeDatabase(path.join(temporaryDirectory, "test.sqlite"));
const server = createApp(database).listen(0, "127.0.0.1");
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  database.close();
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("stores a reading and returns its three camera measurements", async () => {
  const payload = {
    timestamp: "10/12/2026 16:00:00",
    temperature_c: 24.5,
    humidity_percent: 67.2,
    cameras: [
      { id: 1, gpio: 32, luminosity_adc: 1200 },
      { id: 2, gpio: 33, luminosity_adc: 1800 },
      { id: 3, gpio: 34, luminosity_adc: 2400 },
    ],
  };

  const postResponse = await fetch(`${baseUrl}/api/leituras`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(postResponse.status, 201);

  const getResponse = await fetch(`${baseUrl}/api/leituras?limit=10`);
  assert.equal(getResponse.status, 200);
  const result = await getResponse.json();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].measured_at, payload.timestamp);
  assert.equal(result.items[0].temperature_c, payload.temperature_c);
  assert.deepEqual(result.items[0].cameras, payload.cameras);
});

test("downloads every reading as a spreadsheet-friendly CSV table", async () => {
  const response = await fetch(`${baseUrl}/api/leituras.csv`);
  const csvBytes = Buffer.from(await response.arrayBuffer());
  const csv = csvBytes.toString("utf8");

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/csv/);
  assert.match(response.headers.get("content-disposition"), /attachment/);
  assert.deepEqual([...csvBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(csv, /camera_1_luminosidade_adc/);
  assert.match(csv, /"10\/12\/2026 16:00:00";/);
  assert.match(csv, /"32";"1200";"33";"1800";"34";"2400"/);
});

test("rejects readings with invalid camera measurements", async () => {
  const response = await fetch(`${baseUrl}/api/leituras`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      timestamp: "10/12/2026 16:01:00",
      temperature_c: null,
      humidity_percent: null,
      cameras: [
        { id: 1, gpio: 32, luminosity_adc: 1200 },
        { id: 1, gpio: 33, luminosity_adc: 1800 },
        { id: 3, gpio: 34, luminosity_adc: 5000 },
      ],
    }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /ids das cameras/);
});

test("stores unavailable sensor values as null", async () => {
  const response = await fetch(`${baseUrl}/api/leituras`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      timestamp: "10/12/2026 16:02:00",
      temperature_c: null,
      humidity_percent: null,
      cameras: [
        { id: 1, gpio: 32, luminosity_adc: 10 },
        { id: 2, gpio: 33, luminosity_adc: 20 },
        { id: 3, gpio: 34, luminosity_adc: 30 },
      ],
    }),
  });

  assert.equal(response.status, 201);
  const result = await (await fetch(`${baseUrl}/api/leituras?limit=1`)).json();
  assert.equal(result.items[0].temperature_c, null);
  assert.equal(result.items[0].humidity_percent, null);
});
