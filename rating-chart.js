const ratingHistory = new Map();
const ratingCanvas = document.querySelector('#rating-chart');
const chartStatus = document.querySelector('#chart-status');
const chartLegend = document.querySelector('#chart-legend');
const seriesColors = ['#9debd9', '#ffc480', '#b9a6ff', '#8cc8ff', '#ff9ebe', '#d0e883'];
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
let plottedSeries = [];

function recordRatingHistory(handle, data) {
  if (data.contests) {
    data.contests = data.contests
      .filter(contest => Number.isFinite(contest.ratingUpdateTimeSeconds) && Number.isFinite(contest.newRating))
      .sort((a, b) => a.ratingUpdateTimeSeconds - b.ratingUpdateTimeSeconds);
  }
  ratingHistory.set(handle.toLowerCase(), data);
}

function updateRatingChart(handles, ownHandle) {
  plottedSeries = [];
  const messages = [];
  chartLegend.replaceChildren();
  handles.forEach((handle, index) => {
    const data = ratingHistory.get(handle.toLowerCase());
    if (!data) {
      messages.push(`Loading history for ${handle}.`);
    } else if (data.error) {
      messages.push(`Rating history unavailable for ${handle}.`);
    } else if (!data.contests.length) {
      messages.push(`${handle} has no rated contests.`);
    } else {
      const color = seriesColors[index % seriesColors.length];
      const isOwn = handle.toLowerCase() === ownHandle.toLowerCase();
      plottedSeries.push({ contests: data.contests, color, isOwn });
      const label = document.createElement('li');
      label.style.setProperty('--line-color', color);
      label.textContent = `${handle}${isOwn ? ' (you)' : ''} · ${data.contests.at(-1).newRating}`;
      chartLegend.append(label);
    }
  });
  ratingCanvas.hidden = plottedSeries.length === 0;
  chartStatus.textContent = handles.length ? messages.join(' ') : 'Add your handle and another handle to compare contest ratings.';
  drawRatingChart();
}

function drawRatingChart() {
  if (!plottedSeries.length) return;
  const { width, height } = ratingCanvas.getBoundingClientRect();
  if (width < 100 || height < 100) return;
  const scale = window.devicePixelRatio || 1;
  ratingCanvas.width = Math.round(width * scale);
  ratingCanvas.height = Math.round(height * scale);
  const ctx = ratingCanvas.getContext('2d');
  ctx.scale(scale, scale);

  const points = plottedSeries.flatMap(series => series.contests);
  const times = points.map(point => point.ratingUpdateTimeSeconds);
  const ratings = points.map(point => point.newRating);
  const first = Math.min(...times);
  const last = Math.max(...times);
  const lowest = Math.floor(Math.min(...ratings) / 100) * 100;
  const highest = Math.max(lowest + 100, Math.ceil(Math.max(...ratings) / 100) * 100);
  const left = 43, right = width - 16, top = 12, bottom = height - 30;
  const x = time => first === last ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left);
  const y = rating => bottom - (rating - lowest) / (highest - lowest) * (bottom - top);

  ctx.font = '12px system-ui';
  ctx.fillStyle = '#aebad0';
  ctx.strokeStyle = '#33415a';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const step = Math.ceil((highest - lowest) / 500) * 100;
  for (let rating = lowest; rating <= highest; rating += step) {
    ctx.beginPath();
    ctx.moveTo(left, y(rating));
    ctx.lineTo(right, y(rating));
    ctx.stroke();
    ctx.fillText(rating, left - 7, y(rating));
  }

  ctx.textBaseline = 'top';
  const tickCount = first === last ? 1 : Math.max(2, Math.floor((right - left) / 110));
  for (let i = 0; i < tickCount; i++) {
    const time = first + (last - first) * i / Math.max(1, tickCount - 1);
    ctx.textAlign = tickCount === 1 ? 'center' : i === 0 ? 'left' : i === tickCount - 1 ? 'right' : 'center';
    ctx.fillText(dateFormat.format(time * 1000), x(time), bottom + 9);
  }

  for (const { contests, color, isOwn } of plottedSeries) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = isOwn ? 3 : 2;
    ctx.beginPath();
    contests.forEach((contest, index) => {
      const px = x(contest.ratingUpdateTimeSeconds);
      const py = y(contest.newRating);
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    const latest = contests.at(-1);
    ctx.beginPath();
    ctx.arc(x(latest.ratingUpdateTimeSeconds), y(latest.newRating), 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

new ResizeObserver(drawRatingChart).observe(ratingCanvas);
