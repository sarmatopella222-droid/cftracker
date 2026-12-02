const ownInput = document.querySelector('#own');
const followInput = document.querySelector('#follow');
const status = document.querySelector('#status');
const profiles = document.querySelector('#profiles');
const refresh = document.querySelector('#refresh');
const controls = [...document.querySelectorAll('form button'), refresh];
const storageKey = 'codeforces-tracker';
const results = new Map();
const handleKey = handle => handle.toLowerCase();

let saved = { own: '', following: [] };
try {
  const stored = JSON.parse(localStorage.getItem(storageKey));
  if (stored && typeof stored.own === 'string' && Array.isArray(stored.following)) {
    saved = stored;
  }
} catch {
  // The tracker can still run with browser storage disabled.
}
ownInput.value = saved.own;

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

let nextRequest = 0;
async function request(method, params) {
  const start = Math.max(Date.now(), nextRequest);
  nextRequest = start + 2100;
  await new Promise(resolve => setTimeout(resolve, start - Date.now()));
  const response = await fetch(
    `https://codeforces.com/api/${method}?${new URLSearchParams(params)}`,
    { signal: AbortSignal.timeout(12000) }
  );
  const payload = await response.json();
  if (!response.ok || payload.status !== 'OK') {
    throw new Error(payload.comment || 'Codeforces data is unavailable.');
  }
  return payload.result;
}

function analyze(submissions) {
  const problems = new Map();
  for (const { verdict, problem } of submissions) {
    if (verdict !== 'OK' || !problem) continue;
    const id = [problem.contestId ?? problem.problemsetName ?? '', problem.index, problem.name].join('/');
    if (!problems.has(id)) problems.set(id, problem);
  }
  const buckets = new Map();
  for (const problem of problems.values()) {
    const rating = problem.rating ?? 'Unrated';
    buckets.set(rating, (buckets.get(rating) ?? 0) + 1);
  }
  return { total: problems.size, recent: [...problems.values()].slice(0, 5), buckets };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function metric(list, label, value) {
  const group = element('div');
  group.append(element('dt', label), element('dd', value));
  list.append(group);
}

function render() {
  profiles.replaceChildren();
  updateRatingChart([saved.own, ...saved.following].filter(Boolean), saved.own);
  const baseline = results.get(handleKey(saved.own))?.user?.rating;
  for (const handle of [saved.own, ...saved.following].filter(Boolean)) {
    const isOwn = handleKey(handle) === handleKey(saved.own);
    const data = results.get(handleKey(handle));
    const card = element('article', undefined, 'profile');
    const header = element('header');
    const title = element('h3');
    const link = element('a', data?.user?.handle ?? handle);
    link.href = `https://codeforces.com/profile/${encodeURIComponent(handle)}`;
    title.append(link);
    header.append(title);
    const remove = element('button', 'Remove', 'secondary');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${isOwn ? 'your handle' : handle}`);
    remove.addEventListener('click', () => {
      if (isOwn) {
        saved.own = '';
        ownInput.value = '';
      } else {
        saved.following = saved.following.filter(item => item !== handle);
      }
      status.textContent = persist() ? 'Handle removed.' : 'Handle removed for this session.';
      render();
    });
    header.append(remove);
    card.append(header);

    if (data?.user) {
      const { rating, maxRating, rank } = data.user;
      const difference = rating != null && baseline != null ? rating - baseline : null;
      const stats = element('dl');
      metric(stats, 'Current rating', rating ?? 'Unrated');
      metric(stats, 'Peak rating', maxRating ?? 'Unrated');
      metric(stats, 'Rank', rank ?? 'Unrated');
      if (isOwn) metric(stats, 'Comparison', 'Your handle');
      else metric(stats, 'Rating vs. yours', difference == null ? 'Unavailable' : `${difference > 0 ? '+' : ''}${difference}`);
      card.append(stats);
    }
    if (data?.analysis) {
      const { total, recent, buckets } = data.analysis;
      card.append(element('p', `${total} unique problems solved in the latest ${data.submissions} submissions.`));
      if (total > 0) {
        const detail = element('details');
        detail.append(element('summary', 'Problem difficulty and recent solves'));
        const distribution = [...buckets].sort(([a], [b]) => {
          return (a === 'Unrated' ? Infinity : a) - (b === 'Unrated' ? Infinity : b);
        });
        detail.append(element('p', distribution.map(([rating, count]) => `${rating} (${count})`).join(' · ')));
        const recentList = element('ul');
        for (const problem of recent) {
          const item = element('li');
          if (problem.contestId) {
            const problemLink = element('a', problem.name);
            problemLink.href = `https://codeforces.com/contest/${problem.contestId}/problem/${encodeURIComponent(problem.index)}`;
            item.append(problemLink);
          } else {
            item.textContent = problem.name;
          }
          recentList.append(item);
        }
        detail.append(recentList);
        card.append(detail);
      }
    } else {
      card.append(element('p', data?.error ?? 'Waiting for Codeforces data…'));
    }
    profiles.append(card);
  }
}

async function loadRatingHistory(handle) {
  try {
    const contests = await request('user.rating', { handle });
    recordRatingHistory(handle, { contests });
  } catch {
    recordRatingHistory(handle, { error: true });
  }
  updateRatingChart([saved.own, ...saved.following].filter(Boolean), saved.own);
}

async function loadSubmissions(handle, user) {
  try {
    const submissions = await request('user.status', { handle, from: 1, count: 500 });
    results.set(handleKey(handle), { user, submissions: submissions.length, analysis: analyze(submissions) });
  } catch (error) {
    results.set(handleKey(handle), { user, error: `Submissions unavailable. ${error.message}` });
  }
  render();
}

async function run(action) {
  controls.forEach(button => { button.disabled = true; });
  try {
    await action();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    controls.forEach(button => { button.disabled = false; });
  }
}

function saveHandle(input, isOwn) {
  const handle = input.value.trim();
  if (!/^[A-Za-z0-9_.-]{1,24}$/.test(handle)) return;
  const key = handleKey(handle);
  if (!isOwn && [saved.own, ...saved.following].some(item => handleKey(item) === key)) {
    status.textContent = 'That handle is already on your dashboard.';
    return;
  }
  run(async () => {
    status.textContent = `Looking up ${handle}…`;
    const [user] = await request('user.info', { handles: handle });
    if (isOwn) {
      saved.own = user.handle;
      ownInput.value = user.handle;
      saved.following = saved.following.filter(item => handleKey(item) !== key);
    } else {
      saved.following.push(user.handle);
      followInput.value = '';
    }
    const persisted = persist();
    results.set(key, { user });
    render();
    await loadRatingHistory(user.handle);
    await loadSubmissions(user.handle, user);
    status.textContent = persisted ? 'Handle saved.' : 'Handle added. Browser storage is unavailable.';
  });
}

async function refreshAll() {
  const handles = [saved.own, ...saved.following].filter(Boolean);
  if (!handles.length) {
    status.textContent = 'Enter your handle or add someone to follow.';
    return;
  }
  status.textContent = 'Fetching Codeforces profiles…';
  for (const handle of handles) {
    try {
      const [user] = await request('user.info', { handles: handle });
      results.set(handleKey(handle), { user });
    } catch (error) {
      results.set(handleKey(handle), { error: `Profile unavailable. ${error.message}` });
    }
  }
  render();
  for (const handle of handles) {
    const data = results.get(handleKey(handle));
    if (data?.user) {
      status.textContent = `Loading rating history for ${handle}…`;
      await loadRatingHistory(data.user.handle);
    } else {
      recordRatingHistory(handle, { error: true });
    }
  }
  updateRatingChart([saved.own, ...saved.following].filter(Boolean), saved.own);
  for (const handle of handles) {
    const user = results.get(handleKey(handle))?.user;
    if (user) {
      status.textContent = `Loading submissions for ${handle}…`;
      await loadSubmissions(user.handle, user);
    }
  }
  status.textContent = 'Refresh complete.';
}

document.querySelector('#own-form').addEventListener('submit', event => {
  event.preventDefault();
  saveHandle(ownInput, true);
});
document.querySelector('#follow-form').addEventListener('submit', event => {
  event.preventDefault();
  saveHandle(followInput, false);
});
refresh.addEventListener('click', () => run(refreshAll));
render();
run(refreshAll);
