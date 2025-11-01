const state = new Map(); // key = `${instance}:${op}`

export function getKey(instanceId, op){ return `${instanceId}:${op}`; }

export function getState(key){
  const now = Date.now();
  const s = state.get(key) || { fails:0, openedUntil:0 };
  if (s.openedUntil && s.openedUntil <= now) { s.fails = 0; s.openedUntil = 0; state.set(key, s); }
  return s;
}

export function onSuccess(key){ state.set(key, { fails:0, openedUntil:0 }); }

export function onFailure(key, cfg){
  const s = getState(key);
  s.fails += 1;
  if (s.fails >= (cfg.threshold || 5)) {
    const base = cfg.baseOpenMs || 5000;
    const factor = Math.min(s.fails - (cfg.threshold||5), 5);
    s.openedUntil = Date.now() + base * Math.pow(2, factor); // exponential
  }
  state.set(key, s);
}

export function canCall(key){
  const s = getState(key);
  return s.openedUntil === 0;
}
