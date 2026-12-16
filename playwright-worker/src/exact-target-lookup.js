// Exact target identity is transport evidence only. Callers retain native
// pre/post admission and the Console-owned lease across the operation.
export async function readExactPageTargetId(page, timeoutMs = 2000) {
  let session, expired = false, detached = false, timer;
  const detach = () => {
    if (session && !detached) {
      detached = true;
      Promise.resolve().then(() => session.detach()).catch(() => {});
    }
  };
  const read = (async () => {
    try {
      if (page.isClosed()) return null;
      session = await page.context().newCDPSession(page);
      if (expired) throw Error('Exact target identity deadline');
      const reply = await session.send('Target.getTargetInfo');
      const id = reply?.targetInfo?.targetId;
      if (!/^[a-f0-9]{32}$/i.test(id ?? '')) throw Error('Exact target identity unavailable');
      return page.isClosed() ? null : id;
    } finally { detach(); }
  })();
  try {
    return await Promise.race([read, new Promise((_, reject) => {
      timer = setTimeout(() => { expired = true; detach(); reject(Error('Exact target identity deadline')); }, timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

// Prefer an already attached page, but only after a fresh CDP identity check.
// A missing target is distinct from an unknown/expired inventory: the latter
// must never trigger attach recovery or mutation replay.
export async function findExactAttachedPage(pages, targetId, preferred, {
  readId = readExactPageTargetId, budgetMs = 6000, now = () => performance.now()
} = {}) {
  if (!/^[a-f0-9]{32}$/i.test(targetId ?? '') || !Array.isArray(pages) || pages.length > 128)
    throw Error('Invalid exact target inventory');
  const deadline = now() + budgetMs;
  const candidates = [...new Set(pages)].filter(p => !p.isClosed());
  const verify = p => {
    const remaining = deadline - now();
    if (remaining <= 0) throw Error('Exact target lookup deadline');
    return readId(p, Math.min(2000, remaining));
  };
  if (preferred && candidates.includes(preferred) && await verify(preferred) === targetId) {
    if (now() >= deadline) throw Error('Exact target lookup deadline');
    return preferred.isClosed() ? null : preferred;
  }
  const rest = candidates.filter(p => p !== preferred);
  const matches = [];
  for (let offset = 0; offset < rest.length; offset += 8) {
    const batch = rest.slice(offset,offset+8);
    const ids = await Promise.all(batch.map(verify));
    ids.forEach((id,i) => { if (id === targetId) matches.push(batch[i]); });
  }
  if (now() >= deadline) throw Error('Exact target lookup deadline');
  if (matches.length > 1) throw Error('Ambiguous exact target identity');
  return matches[0] && !matches[0].isClosed() ? matches[0] : null;
}
