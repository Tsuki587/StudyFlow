// 回收站与学习数据在同一笔 IndexedDB 事务中写入，独立于同步副本。
export function discard(db, items, note = false) {
  const ids = new Set(items.map((x) => x.id));
  const entry = {
    time: Date.now(),
    title: note ? items[0].title : items[0].chapter,
  };
  if (note)
    return [
      { ...db, notebooks: db.notebooks.filter((n) => !ids.has(n.id)) },
      { ...entry, notebooks: items },
    ];
  const subjects = new Set(items.map((q) => q.subject));
  entry.subjects = db.subjects.filter((s) => subjects.has(s.id));
  const next = { ...db };
  entry.positions = {};
  for (const key of ["questions", "logs", "runs", "stars", "unsure"]) {
    entry[key] = [];
    next[key] = [];
    entry.positions[key] = [];
    for (const [i, x] of db[key].entries()) {
      const match =
        key === "runs"
          ? x.items.some((it) => ids.has(it.id))
          : ids.has(key === "stars" || key === "unsure" ? x : x.id);
      if (match) {
        entry.positions[key].push(i);
        entry[key].push(x);
      } else next[key].push(x);
    }
  }
  return [next, entry];
}

export function recover(db, entry) {
  const next = { ...db };
  if (entry.notebooks) {
    const notes = db.notebooks || [];
    if (notes.some((n) => n.id === entry.notebooks[0].id)) return null;
    return { ...db, notebooks: [...entry.notebooks, ...notes] };
  }
  const present = new Set(db.questions.map((q) => q.id));
  if (entry.questions.some((q) => present.has(q.id))) return null;
  next.subjects = db.subjects.concat(
    entry.subjects.filter((s) => !db.subjects.some((x) => x.id === s.id)),
  );
  for (const key of ["questions", "logs", "stars", "unsure", "runs"]) {
    next[key] = db[key].slice();
    entry[key].forEach((value, i) => {
      if (key === "runs" && db.runs.some((r) => r.id === value.id)) return;
      next[key].splice(entry.positions[key][i] ?? next[key].length, 0, value);
    });
  }
  return next;
}

// 跨题库的练习等到所含题目全部恢复后才放回练习列表。
export function recoverBatch(db, bin, time) {
  const entry = bin.find((x) => x.time === time);
  if (!entry) return null;
  const next = recover(db, entry);
  if (!next) return null;
  const remaining = bin.filter((x) => x !== entry);
  if (entry.runs?.length) {
    const present = new Set(next.questions.map((q) => q.id));
    next.runs = next.runs.filter((r) => {
      if (!entry.runs.includes(r)) return true;
      const missing = r.items.find((it) => !present.has(it.id));
      if (!missing) return true;
      const index = remaining.findIndex((x) =>
        x.questions?.some((q) => q.id === missing.id),
      );
      if (index >= 0) {
        const owner = remaining[index];
        remaining[index] = { ...owner, runs: [...owner.runs, r] };
      }
      return false;
    });
  }
  return [next, remaining];
}
