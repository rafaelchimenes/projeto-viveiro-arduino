const SVG_NS = "http://www.w3.org/2000/svg";
const colors = ["#25834e", "#d18c26", "#447fc1"];
let readings = [];

function addSvgElement(svg, name, attributes, text) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  svg.append(element);
  return element;
}

function formatValue(value, suffix = "") {
  return Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : "—";
}

function average(values) {
  const validValues = values.filter(Number.isFinite);
  if (validValues.length === 0) {
    return null;
  }
  return validValues.reduce((sum, value) => sum + value, 0) / validValues.length;
}

function filterByPeriod(items) {
  const selectedPeriod = document.querySelector("#period").value;
  if (selectedPeriod === "all") {
    return items;
  }
  const cutoff = Date.now() - Number(selectedPeriod) * 24 * 60 * 60 * 1000;
  return items.filter((item) => Date.parse(item.received_at) >= cutoff);
}

function renderChart(containerId, items, series, unit) {
  const container = document.getElementById(containerId);
  container.replaceChildren();

  const hasData = items.some((item) =>
    series.some((entry) => Number.isFinite(entry.value(item))),
  );
  if (!hasData) {
    const empty = document.createElement("div");
    empty.className = "chart-empty";
    empty.textContent = "Sem dados para o período selecionado.";
    container.append(empty);
    return;
  }

  const width = 760;
  const height = 250;
  const margin = { top: 16, right: 18, bottom: 34, left: 54 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const allValues = items.flatMap((item) =>
    series.map((entry) => entry.value(item)).filter(Number.isFinite),
  );
  let minimum = Math.min(...allValues);
  let maximum = Math.max(...allValues);
  if (minimum === maximum) {
    minimum -= 1;
    maximum += 1;
  }
  const padding = (maximum - minimum) * 0.1;
  minimum -= padding;
  maximum += padding;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Gráfico de ${unit}`);

  for (let tick = 0; tick <= 4; tick += 1) {
    const ratio = tick / 4;
    const y = margin.top + ratio * plotHeight;
    const value = maximum - ratio * (maximum - minimum);
    addSvgElement(
      svg,
      "line",
      { x1: margin.left, y1: y, x2: width - margin.right, y2: y, stroke: "#e8ede8" },
    );
    addSvgElement(
      svg,
      "text",
      { x: margin.left - 8, y: y + 4, "text-anchor": "end", fill: "#718078", "font-size": 11 },
      value.toFixed(1),
    );
  }

  for (const [seriesIndex, entry] of series.entries()) {
    let pathData = "";
    let isFirstPoint = true;
    items.forEach((item, index) => {
      const value = entry.value(item);
      if (!Number.isFinite(value)) {
        isFirstPoint = true;
        return;
      }
      const x =
        margin.left +
        (items.length <= 1 ? 0.5 : index / (items.length - 1)) * plotWidth;
      const y = margin.top + ((maximum - value) / (maximum - minimum)) * plotHeight;
      pathData += `${isFirstPoint ? "M" : "L"}${x},${y} `;
      isFirstPoint = false;
    });
    addSvgElement(svg, "path", {
      d: pathData.trim(),
      fill: "none",
      stroke: colors[seriesIndex % colors.length],
      "stroke-width": 2.5,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
  }

  addSvgElement(
    svg,
    "text",
    { x: margin.left, y: height - 8, fill: "#718078", "font-size": 11 },
    items.length ? new Date(items[0].received_at).toLocaleString() : "",
  );
  addSvgElement(
    svg,
    "text",
    { x: width - margin.right, y: height - 8, "text-anchor": "end", fill: "#718078", "font-size": 11 },
    items.length ? new Date(items[items.length - 1].received_at).toLocaleString() : "",
  );
  container.append(svg);

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  series.forEach((entry, index) => {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("span");
    swatch.className = "legend-swatch";
    swatch.style.backgroundColor = colors[index % colors.length];
    item.append(swatch, document.createTextNode(entry.label));
    legend.append(item);
  });
  container.append(legend);
}

function renderTable(items) {
  const body = document.querySelector("#readings-table");
  body.replaceChildren();

  if (items.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "empty-row";
    cell.textContent = "Nenhuma leitura encontrada para este período.";
    row.append(cell);
    body.append(row);
    return;
  }

  for (const reading of items.slice(0, 100)) {
    const row = document.createElement("tr");
    const cameraValues = [1, 2, 3].map((cameraId) =>
      reading.cameras.find((camera) => camera.id === cameraId)?.luminosity_adc,
    );
    const values = [
      reading.measured_at,
      new Date(reading.received_at).toLocaleString(),
      formatValue(reading.temperature_c, " °C"),
      formatValue(reading.humidity_percent, " %"),
      ...cameraValues.map((value) => (Number.isFinite(value) ? value : "—")),
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.append(cell);
    }
    body.append(row);
  }
}

function renderDashboard() {
  const filtered = filterByPeriod(readings);
  const chartItems = [...filtered].reverse();
  const temperatureAverage = average(filtered.map((item) => item.temperature_c));
  const humidityAverage = average(filtered.map((item) => item.humidity_percent));
  const lightValues = filtered.flatMap((item) =>
    item.cameras.map((camera) => camera.luminosity_adc),
  );
  const lightAverage = average(lightValues);

  document.querySelector("#record-count").textContent = String(filtered.length);
  document.querySelector("#average-temperature").textContent =
    formatValue(temperatureAverage, " °C");
  document.querySelector("#average-humidity").textContent =
    formatValue(humidityAverage, " %");
  document.querySelector("#average-light").textContent = formatValue(lightAverage);
  document.querySelector("#loaded-count").textContent =
    `Exibindo ${Math.min(filtered.length, 100)} de ${filtered.length} registros`;

  renderChart(
    "temperature-chart",
    chartItems,
    [{ label: "Temperatura (°C)", value: (item) => item.temperature_c }],
    "temperatura",
  );
  renderChart(
    "humidity-chart",
    chartItems,
    [{ label: "Umidade (%)", value: (item) => item.humidity_percent }],
    "umidade",
  );
  renderChart(
    "light-chart",
    chartItems,
    [1, 2, 3].map((cameraId) => ({
      label: `Câmera ${cameraId}`,
      value: (item) =>
        item.cameras.find((camera) => camera.id === cameraId)?.luminosity_adc,
    })),
    "luminosidade por câmera",
  );
  renderTable(filtered);
}

async function loadReadings() {
  const status = document.querySelector("#status");
  status.classList.remove("error");
  status.textContent = "Atualizando dados…";
  document.querySelector("#refresh").disabled = true;

  try {
    const response = await fetch("/api/leituras?limit=1000");
    if (!response.ok) {
      throw new Error(`A API respondeu com HTTP ${response.status}.`);
    }
    const result = await response.json();
    if (!Array.isArray(result.items)) {
      throw new Error("A resposta da API não contém a lista de leituras.");
    }
    readings = result.items;
    renderDashboard();
    status.textContent = `Atualizado às ${new Date().toLocaleTimeString()}.`;
  } catch (error) {
    status.classList.add("error");
    status.textContent = `Não foi possível carregar os dados: ${error.message}`;
  } finally {
    document.querySelector("#refresh").disabled = false;
  }
}

document.querySelector("#period").addEventListener("change", renderDashboard);
document.querySelector("#refresh").addEventListener("click", loadReadings);
loadReadings();
