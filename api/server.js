const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const express = require("express");
const Database = require("better-sqlite3");

const DEFAULT_DATABASE_PATH = path.join(__dirname, "data", "viveiro.sqlite");

function initializeDatabase(databasePath = DEFAULT_DATABASE_PATH) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

  const database = new Database(databasePath);
  database.pragma("foreign_keys = ON");
  database.pragma("journal_mode = WAL");
  database.exec(`
    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      measured_at TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      temperature_c REAL,
      humidity_percent REAL
    );

    CREATE TABLE IF NOT EXISTS camera_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reading_id INTEGER NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
      camera_id INTEGER NOT NULL,
      gpio INTEGER NOT NULL,
      luminosity_adc INTEGER NOT NULL,
      UNIQUE (reading_id, camera_id)
    );

    CREATE INDEX IF NOT EXISTS readings_received_at_idx
      ON readings(received_at DESC, id DESC);
  `);

  return database;
}

function validatePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return "O corpo da requisicao deve ser um objeto JSON.";
  }

  if (
    typeof payload.timestamp !== "string" ||
    payload.timestamp.trim().length === 0 ||
    payload.timestamp.length > 64
  ) {
    return "timestamp deve ser uma string nao vazia de ate 64 caracteres.";
  }

  for (const field of ["temperature_c", "humidity_percent"]) {
    const value = payload[field];
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value))) {
      return `${field} deve ser um numero finito ou null.`;
    }
  }

  if (
    payload.humidity_percent !== null &&
    (payload.humidity_percent < 0 || payload.humidity_percent > 100)
  ) {
    return "humidity_percent deve estar entre 0 e 100.";
  }

  if (!Array.isArray(payload.cameras) || payload.cameras.length !== 3) {
    return "cameras deve conter exatamente tres leituras.";
  }

  const cameraIds = new Set();
  for (const camera of payload.cameras) {
    if (!camera || typeof camera !== "object" || Array.isArray(camera)) {
      return "Cada item de cameras deve ser um objeto.";
    }
    if (!Number.isInteger(camera.id) || camera.id < 1 || camera.id > 3) {
      return "O id de cada camera deve ser 1, 2 ou 3.";
    }
    if (cameraIds.has(camera.id)) {
      return "Os ids das cameras nao podem se repetir.";
    }
    if (!Number.isInteger(camera.gpio) || camera.gpio < 0 || camera.gpio > 48) {
      return "gpio deve ser um numero inteiro entre 0 e 48.";
    }
    if (
      !Number.isInteger(camera.luminosity_adc) ||
      camera.luminosity_adc < 0 ||
      camera.luminosity_adc > 4095
    ) {
      return "luminosity_adc deve ser um inteiro entre 0 e 4095.";
    }
    cameraIds.add(camera.id);
  }

  return null;
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function* generateCsvRows(rows) {
  const columns = [
    "id",
    "data_hora_rtc",
    "recebido_em",
    "temperatura_c",
    "umidade_percentual",
    "camera_1_gpio",
    "camera_1_luminosidade_adc",
    "camera_2_gpio",
    "camera_2_luminosidade_adc",
    "camera_3_gpio",
    "camera_3_luminosidade_adc",
  ];
  yield "\uFEFF";
  yield `${columns.map(csvCell).join(";")}\r\n`;

  for (const row of rows) {
    const values = [
      row.id,
      row.measured_at,
      row.received_at,
      row.temperature_c,
      row.humidity_percent,
      row.camera_1_gpio,
      row.camera_1_luminosity_adc,
      row.camera_2_gpio,
      row.camera_2_luminosity_adc,
      row.camera_3_gpio,
      row.camera_3_luminosity_adc,
    ];
    yield `${values.map(csvCell).join(";")}\r\n`;
  }
}

function createApp(database) {
  const app = express();
  app.use(express.json({ limit: "16kb" }));
  app.use(express.static(path.join(__dirname, "public")));

  const insertReading = database.prepare(`
    INSERT INTO readings (measured_at, temperature_c, humidity_percent)
    VALUES (@timestamp, @temperature_c, @humidity_percent)
  `);
  const insertCameraReading = database.prepare(`
    INSERT INTO camera_readings (reading_id, camera_id, gpio, luminosity_adc)
    VALUES (@readingId, @cameraId, @gpio, @luminosityAdc)
  `);
  const saveReading = database.transaction((payload) => {
    const result = insertReading.run(payload);
    for (const camera of payload.cameras) {
      insertCameraReading.run({
        readingId: result.lastInsertRowid,
        cameraId: camera.id,
        gpio: camera.gpio,
        luminosityAdc: camera.luminosity_adc,
      });
    }
    return Number(result.lastInsertRowid);
  });

  app.get("/api/health", (request, response) => {
    response.json({ status: "ok" });
  });

  app.get("/api/leituras.csv", (request, response) => {
    const rows = database
      .prepare(`
        SELECT
          readings.id,
          readings.measured_at,
          readings.received_at,
          readings.temperature_c,
          readings.humidity_percent,
          MAX(CASE WHEN cameras.camera_id = 1 THEN cameras.gpio END) AS camera_1_gpio,
          MAX(CASE WHEN cameras.camera_id = 1 THEN cameras.luminosity_adc END) AS camera_1_luminosity_adc,
          MAX(CASE WHEN cameras.camera_id = 2 THEN cameras.gpio END) AS camera_2_gpio,
          MAX(CASE WHEN cameras.camera_id = 2 THEN cameras.luminosity_adc END) AS camera_2_luminosity_adc,
          MAX(CASE WHEN cameras.camera_id = 3 THEN cameras.gpio END) AS camera_3_gpio,
          MAX(CASE WHEN cameras.camera_id = 3 THEN cameras.luminosity_adc END) AS camera_3_luminosity_adc
        FROM readings
        LEFT JOIN camera_readings AS cameras ON cameras.reading_id = readings.id
        GROUP BY readings.id
        ORDER BY readings.received_at, readings.id
      `)
      .iterate();

    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader(
      "Content-Disposition",
      'attachment; filename="leituras-viveiro.csv"',
    );

    const csvStream = Readable.from(generateCsvRows(rows));
    csvStream.on("error", (error) => {
      console.error(error);
      response.destroy(error);
    });
    csvStream.pipe(response);
  });

  app.post("/api/leituras", (request, response) => {
    const validationError = validatePayload(request.body);
    if (validationError) {
      response.status(400).json({ error: validationError });
      return;
    }

    const readingId = saveReading(request.body);
    response.status(201).json({ id: readingId, message: "Leitura registrada." });
  });

  app.get("/api/leituras", (request, response) => {
    const requestedLimit = Number(request.query.limit);
    const limit =
      Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 1000)
        : 200;
    const rows = database
      .prepare(`
        WITH latest_readings AS (
          SELECT id, measured_at, received_at, temperature_c, humidity_percent
          FROM readings
          ORDER BY received_at DESC, id DESC
          LIMIT ?
        )
        SELECT
          readings.id,
          readings.measured_at,
          readings.received_at,
          readings.temperature_c,
          readings.humidity_percent,
          cameras.camera_id,
          cameras.gpio,
          cameras.luminosity_adc
        FROM latest_readings AS readings
        LEFT JOIN camera_readings AS cameras ON cameras.reading_id = readings.id
        ORDER BY readings.received_at DESC, readings.id DESC, cameras.camera_id
      `)
      .all(limit);

    const readingsById = new Map();
    for (const row of rows) {
      let reading = readingsById.get(row.id);
      if (!reading) {
        reading = {
          id: row.id,
          measured_at: row.measured_at,
          received_at: row.received_at,
          temperature_c: row.temperature_c,
          humidity_percent: row.humidity_percent,
          cameras: [],
        };
        readingsById.set(row.id, reading);
      }

      if (row.camera_id !== null) {
        reading.cameras.push({
          id: row.camera_id,
          gpio: row.gpio,
          luminosity_adc: row.luminosity_adc,
        });
      }
    }

    response.json({ items: Array.from(readingsById.values()) });
  });

  app.use((error, request, response, next) => {
    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
      response.status(400).json({ error: "JSON invalido." });
      return;
    }

    console.error(error);
    response.status(500).json({ error: "Erro interno ao processar a requisicao." });
  });

  return app;
}

if (require.main === module) {
  const database = initializeDatabase();
  const app = createApp(database);
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "0.0.0.0";

  app.listen(port, host, () => {
    console.log(`API e painel disponiveis em http://${host}:${port}`);
    console.log(`Banco SQLite: ${DEFAULT_DATABASE_PATH}`);
  });
}

module.exports = { createApp, initializeDatabase };
