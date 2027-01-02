// Standalone Veilfall replay schema (version 1).
// Validates saved or in-memory replay objects. Does not import the engine, match
// loop, CLI or viewer, so callers can reuse it without changing those modules.
//
// validateReplay(data) -> { ok, errors, version }
// errors: [{ path, code, message }, ...]  (empty when ok)

export const REPLAY_SCHEMA_VERSION = 1;

const TERRAIN_RE = /^[.fhd^~*]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ART_RE = /^[a-z][a-z0-9-]{0,31}$/;
const REL_KEY_RE = /^(\d+)-(\d+)$/;
const RELATIONS = new Set(['peace', 'war', 'alliance']);
const UNIT_TYPES = new Set([
  'warrior', 'archer', 'horseman', 'swordsman', 'catapult', 'knight', 'settler', 'rocket', 'hero',
]);
const MAX_ERRORS = 40;
const MAX_MAP = 100;
const MAX_CIVS = 9;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string';

function push(errors, path, code, message) {
  if (errors.length < MAX_ERRORS) errors.push({ path, code, message });
}

function needObj(errors, value, path) {
  if (!isObj(value)) {
    push(errors, path, 'TYPE_OBJECT', `${path} must be an object`);
    return false;
  }
  return true;
}

function needArr(errors, value, path) {
  if (!Array.isArray(value)) {
    push(errors, path, 'TYPE_ARRAY', `${path} must be an array`);
    return false;
  }
  return true;
}

function checkCivMeta(errors, civ, path) {
  if (!needObj(errors, civ, path)) return;
  if (!isStr(civ.label) || !civ.label) push(errors, `${path}.label`, 'CIV_LABEL', `${path}.label must be a non-empty string`);
  if (!isStr(civ.color) || !COLOR_RE.test(civ.color)) {
    push(errors, `${path}.color`, 'CIV_COLOR', `${path}.color must be a #RRGGBB hex colour`);
  }
  if (civ.letter !== undefined && (!isStr(civ.letter) || !civ.letter)) {
    push(errors, `${path}.letter`, 'CIV_LETTER', `${path}.letter must be a non-empty string when present`);
  }
  if (civ.key !== undefined && !isStr(civ.key)) push(errors, `${path}.key`, 'CIV_KEY', `${path}.key must be a string when present`);
  if (civ.model !== undefined && !isStr(civ.model)) push(errors, `${path}.model`, 'CIV_MODEL', `${path}.model must be a string when present`);
  if (civ.art !== undefined && (!isStr(civ.art) || !ART_RE.test(civ.art))) {
    push(errors, `${path}.art`, 'CIV_ART', `${path}.art must be a short lowercase art key when present`);
  }
}

function checkCivSnap(errors, civ, path, nCivs) {
  if (!needObj(errors, civ, path)) return;
  if (!isStr(civ.name)) push(errors, `${path}.name`, 'SNAP_NAME', `${path}.name must be a string`);
  if (typeof civ.alive !== 'boolean') push(errors, `${path}.alive`, 'SNAP_ALIVE', `${path}.alive must be a boolean`);
  for (const k of ['gold', 'tech', 'score', 'cities', 'pop', 'units']) {
    if (!isFiniteNum(civ[k])) push(errors, `${path}.${k}`, 'SNAP_NUMBER', `${path}.${k} must be a finite number`);
  }
  if (isFiniteNum(civ.gold) && civ.gold < 0) push(errors, `${path}.gold`, 'SNAP_GOLD', `${path}.gold must be >= 0`);
  if (isFiniteNum(civ.tech) && (!isInt(civ.tech) || civ.tech < 0)) {
    push(errors, `${path}.tech`, 'SNAP_TECH', `${path}.tech must be a non-negative integer`);
  }
  if (civ.motto !== undefined && !isStr(civ.motto)) push(errors, `${path}.motto`, 'SNAP_MOTTO', `${path}.motto must be a string when present`);
  if (civ.policy !== undefined && !isStr(civ.policy)) push(errors, `${path}.policy`, 'SNAP_POLICY', `${path}.policy must be a string when present`);
  if (civ.notes !== undefined && !isStr(civ.notes)) push(errors, `${path}.notes`, 'SNAP_NOTES', `${path}.notes must be a string when present`);
  if (civ.origin !== undefined && civ.origin !== null && !isStr(civ.origin)) {
    push(errors, `${path}.origin`, 'SNAP_ORIGIN', `${path}.origin must be a string or null when present`);
  }
  if (civ.kills !== undefined && !isFiniteNum(civ.kills)) push(errors, `${path}.kills`, 'SNAP_KILLS', `${path}.kills must be a finite number when present`);
  if (civ.losses !== undefined && !isFiniteNum(civ.losses)) push(errors, `${path}.losses`, 'SNAP_LOSSES', `${path}.losses must be a finite number when present`);
  if (civ.army !== undefined && !isFiniteNum(civ.army)) push(errors, `${path}.army`, 'SNAP_ARMY', `${path}.army must be a finite number when present`);
  if (civ.doctrines !== undefined && !isObj(civ.doctrines)) {
    push(errors, `${path}.doctrines`, 'SNAP_DOCTRINES', `${path}.doctrines must be an object when present`);
  }
  if (nCivs < 1) push(errors, path, 'SNAP_CIVS', `${path} has no matching meta.civs`);
}

function checkCity(errors, city, path, n, nCivs) {
  if (!needObj(errors, city, path)) return;
  if (!isStr(city.id) || !city.id) push(errors, `${path}.id`, 'CITY_ID', `${path}.id must be a non-empty string`);
  if (!isInt(city.o) || city.o < 0 || city.o >= nCivs) push(errors, `${path}.o`, 'CITY_OWNER', `${path}.o must be a civ index`);
  if (!isInt(city.oo) || city.oo < 0 || city.oo >= nCivs) push(errors, `${path}.oo`, 'CITY_ORIGINAL', `${path}.oo must be a civ index`);
  if (!isStr(city.n)) push(errors, `${path}.n`, 'CITY_NAME', `${path}.n must be a string`);
  if (!isInt(city.x) || city.x < 0 || city.x >= n) push(errors, `${path}.x`, 'CITY_X', `${path}.x must be an in-bounds integer`);
  if (!isInt(city.y) || city.y < 0 || city.y >= n) push(errors, `${path}.y`, 'CITY_Y', `${path}.y must be an in-bounds integer`);
  if (!isInt(city.p) || city.p < 1) push(errors, `${path}.p`, 'CITY_POP', `${path}.p must be an integer >= 1`);
  if (typeof city.cap !== 'boolean') push(errors, `${path}.cap`, 'CITY_CAP', `${path}.cap must be a boolean`);
  if (typeof city.w !== 'boolean') push(errors, `${path}.w`, 'CITY_WALLS', `${path}.w must be a boolean`);
  if (!isFiniteNum(city.hp) || city.hp <= 0) push(errors, `${path}.hp`, 'CITY_HP', `${path}.hp must be a number > 0`);
  if (city.b !== undefined && city.b !== null && !isStr(city.b)) {
    push(errors, `${path}.b`, 'CITY_BUILD', `${path}.b must be a string or null when present`);
  }
}

function checkUnit(errors, unit, path, n, nCivs) {
  if (!Array.isArray(unit) || unit.length < 5) {
    push(errors, path, 'UNIT_TUPLE', `${path} must be [owner, type, x, y, hp]`);
    return;
  }
  const [owner, type, x, y, hp] = unit;
  if (!isInt(owner) || owner < 0 || owner >= nCivs) push(errors, `${path}[0]`, 'UNIT_OWNER', `${path} owner must be a civ index`);
  if (!isStr(type) || !UNIT_TYPES.has(type)) push(errors, `${path}[1]`, 'UNIT_TYPE', `${path} type must be a known unit type`);
  if (!isInt(x) || x < 0 || x >= n) push(errors, `${path}[2]`, 'UNIT_X', `${path} x must be an in-bounds integer`);
  if (!isInt(y) || y < 0 || y >= n) push(errors, `${path}[3]`, 'UNIT_Y', `${path} y must be an in-bounds integer`);
  if (!isFiniteNum(hp) || hp <= 0) push(errors, `${path}[4]`, 'UNIT_HP', `${path} hp must be a number > 0`);
}

function checkOwner(errors, owner, path, n, nCivs) {
  if (!isStr(owner)) {
    push(errors, path, 'OWNER_TYPE', `${path} must be a string`);
    return;
  }
  if (owner.length !== n * n) {
    push(errors, path, 'OWNER_LENGTH', `${path} length must be ${n * n} (meta.n squared)`);
    return;
  }
  for (let i = 0; i < owner.length; i++) {
    const ch = owner[i];
    if (ch === '.') continue;
    if (!/^[0-9]$/.test(ch) || Number(ch) >= nCivs) {
      push(errors, `${path}[${i}]`, 'OWNER_TILE', `${path} tile ${i} must be '.' or a civ index`);
      return;
    }
  }
}

function checkRel(errors, rel, path, nCivs) {
  if (!needObj(errors, rel, path)) return;
  for (const [key, value] of Object.entries(rel)) {
    const m = REL_KEY_RE.exec(key);
    if (!m) {
      push(errors, `${path}.${key}`, 'REL_KEY', `${path} key '${key}' must look like 'i-j'`);
      continue;
    }
    const a = Number(m[1]), b = Number(m[2]);
    if (a >= nCivs || b >= nCivs || a === b) {
      push(errors, `${path}.${key}`, 'REL_INDEX', `${path}.${key} must name two different civ indices`);
    }
    if (!RELATIONS.has(value)) {
      push(errors, `${path}.${key}`, 'REL_VALUE', `${path}.${key} must be peace, war or alliance`);
    }
  }
}

function checkEvent(errors, ev, path, nCivs) {
  if (!needObj(errors, ev, path)) return;
  if (ev.turn !== undefined && !isInt(ev.turn)) push(errors, `${path}.turn`, 'EVENT_TURN', `${path}.turn must be an integer when present`);
  if (ev.type !== undefined && !isStr(ev.type)) push(errors, `${path}.type`, 'EVENT_TYPE', `${path}.type must be a string when present`);
  if (!isStr(ev.text)) push(errors, `${path}.text`, 'EVENT_TEXT', `${path}.text must be a string`);
  if (ev.civs !== undefined) {
    if (!needArr(errors, ev.civs, `${path}.civs`)) return;
    ev.civs.forEach((idx, i) => {
      if (!isInt(idx) || idx < 0 || idx >= nCivs) {
        push(errors, `${path}.civs[${i}]`, 'EVENT_CIV', `${path}.civs[${i}] must be a civ index`);
      }
    });
  }
}

function checkMessage(errors, msg, path, nCivs) {
  if (!needObj(errors, msg, path)) return;
  if (!isInt(msg.from) || msg.from < 0 || msg.from >= nCivs) {
    push(errors, `${path}.from`, 'MSG_FROM', `${path}.from must be a civ index`);
  }
  if (msg.to !== 'all' && (!isInt(msg.to) || msg.to < 0 || msg.to >= nCivs)) {
    push(errors, `${path}.to`, 'MSG_TO', `${path}.to must be a civ index or 'all'`);
  }
  if (!isStr(msg.text)) push(errors, `${path}.text`, 'MSG_TEXT', `${path}.text must be a string`);
}

function checkOrders(errors, orders, path, nCivs) {
  if (!needArr(errors, orders, path)) return;
  if (orders.length !== nCivs) {
    push(errors, path, 'ORDERS_LENGTH', `${path} length must equal meta.civs.length`);
  }
  orders.forEach((order, i) => {
    if (order === null) return;
    if (!needObj(errors, order, `${path}[${i}]`)) return;
    if (order.ms !== undefined && order.ms !== null && !isFiniteNum(order.ms)) {
      push(errors, `${path}[${i}].ms`, 'ORDER_MS', `${path}[${i}].ms must be a finite number when present`);
    }
    if (order.basedOn !== undefined && order.basedOn !== null && !isInt(order.basedOn)) {
      push(errors, `${path}[${i}].basedOn`, 'ORDER_BASED_ON', `${path}[${i}].basedOn must be an integer when present`);
    }
  });
}

function checkUsage(errors, usage, path, nCivs) {
  if (!needArr(errors, usage, path)) return;
  if (usage.length !== nCivs) push(errors, path, 'USAGE_LENGTH', `${path} length must equal meta.civs.length`);
  usage.forEach((row, i) => {
    if (!needObj(errors, row, `${path}[${i}]`)) return;
    for (const k of ['input', 'output', 'calls']) {
      if (row[k] !== undefined && !isFiniteNum(row[k])) {
        push(errors, `${path}[${i}].${k}`, 'USAGE_NUMBER', `${path}[${i}].${k} must be a finite number when present`);
      }
    }
  });
}

function checkTurn(errors, turn, path, ctx) {
  const { n, nCivs, veilTurns } = ctx;
  if (!needObj(errors, turn, path)) return;
  if (!isInt(turn.turn) || turn.turn < 0) push(errors, `${path}.turn`, 'TURN_INDEX', `${path}.turn must be a non-negative integer`);
  if (typeof turn.veilOpen !== 'boolean') push(errors, `${path}.veilOpen`, 'TURN_VEIL', `${path}.veilOpen must be a boolean`);
  if (isInt(veilTurns) && isInt(turn.turn) && typeof turn.veilOpen === 'boolean') {
    const expect = turn.turn > veilTurns;
    if (turn.veilOpen !== expect) {
      push(errors, `${path}.veilOpen`, 'INVARIANT_VEIL', `${path}.veilOpen must be ${expect} on turn ${turn.turn} (veilTurns ${veilTurns})`);
    }
  }

  if (needArr(errors, turn.civs, `${path}.civs`)) {
    if (turn.civs.length !== nCivs) {
      push(errors, `${path}.civs`, 'TURN_CIVS', `${path}.civs length must equal meta.civs.length`);
    }
    turn.civs.forEach((civ, i) => checkCivSnap(errors, civ, `${path}.civs[${i}]`, nCivs));
  }

  if (needArr(errors, turn.cities, `${path}.cities`)) {
    const ids = new Set();
    const owned = Array(nCivs).fill(0);
    turn.cities.forEach((city, i) => {
      checkCity(errors, city, `${path}.cities[${i}]`, n, nCivs);
      if (isObj(city) && isStr(city.id)) {
        if (ids.has(city.id)) push(errors, `${path}.cities[${i}].id`, 'CITY_DUP', `${path} city id '${city.id}' is duplicated`);
        ids.add(city.id);
      }
      if (isObj(city) && isInt(city.o) && city.o >= 0 && city.o < nCivs) owned[city.o]++;
      if (isObj(city) && isStr(turn.owner) && isInt(city.x) && isInt(city.y) && city.x >= 0 && city.y >= 0 && city.x < n && city.y < n) {
        const tile = turn.owner[city.y * n + city.x];
        if (tile !== undefined && isInt(city.o) && tile !== String(city.o)) {
          push(errors, `${path}.cities[${i}]`, 'INVARIANT_CITY_TILE', `${path} city ${city.id || i} owner tile must match city.o`);
        }
      }
    });
    if (Array.isArray(turn.civs) && turn.civs.length === nCivs) {
      turn.civs.forEach((civ, i) => {
        if (isObj(civ) && isFiniteNum(civ.cities) && civ.cities !== owned[i]) {
          push(errors, `${path}.civs[${i}].cities`, 'INVARIANT_CITY_COUNT', `${path}.civs[${i}].cities is ${civ.cities} but ${owned[i]} cities list owner ${i}`);
        }
        if (isObj(civ) && civ.alive === false && owned[i] !== 0) {
          push(errors, `${path}.civs[${i}]`, 'INVARIANT_DEAD_CITIES', `${path} eliminated civ ${i} still owns ${owned[i]} cities`);
        }
      });
    }
  }

  if (needArr(errors, turn.units, `${path}.units`)) {
    turn.units.forEach((unit, i) => checkUnit(errors, unit, `${path}.units[${i}]`, n, nCivs));
  }

  checkOwner(errors, turn.owner, `${path}.owner`, n, nCivs);
  checkRel(errors, turn.rel, `${path}.rel`, nCivs);

  if (turn.proposals !== undefined) {
    if (needArr(errors, turn.proposals, `${path}.proposals`)) {
      turn.proposals.forEach((p, i) => {
        const pp = `${path}.proposals[${i}]`;
        if (!needObj(errors, p, pp)) return;
        if (!isInt(p.from) || p.from < 0 || p.from >= nCivs) push(errors, `${pp}.from`, 'PROP_FROM', `${pp}.from must be a civ index`);
        if (!isInt(p.to) || p.to < 0 || p.to >= nCivs) push(errors, `${pp}.to`, 'PROP_TO', `${pp}.to must be a civ index`);
        if (p.type !== undefined && !isStr(p.type)) push(errors, `${pp}.type`, 'PROP_TYPE', `${pp}.type must be a string when present`);
      });
    }
  }

  if (turn.thoughts !== undefined && !isObj(turn.thoughts)) {
    push(errors, `${path}.thoughts`, 'THOUGHTS_TYPE', `${path}.thoughts must be an object when present`);
  }
  if (turn.errors !== undefined && !isObj(turn.errors)) {
    push(errors, `${path}.errors`, 'ERRORS_TYPE', `${path}.errors must be an object when present`);
  }

  if (turn.events !== undefined) {
    if (needArr(errors, turn.events, `${path}.events`)) {
      turn.events.forEach((ev, i) => checkEvent(errors, ev, `${path}.events[${i}]`, nCivs));
    }
  } else {
    push(errors, `${path}.events`, 'EVENTS_MISSING', `${path}.events must be an array`);
  }

  if (turn.messages !== undefined) {
    if (needArr(errors, turn.messages, `${path}.messages`)) {
      turn.messages.forEach((msg, i) => checkMessage(errors, msg, `${path}.messages[${i}]`, nCivs));
    }
  } else {
    push(errors, `${path}.messages`, 'MESSAGES_MISSING', `${path}.messages must be an array`);
  }

  if (turn.orders !== undefined) checkOrders(errors, turn.orders, `${path}.orders`, nCivs);
  if (turn.usage !== undefined) checkUsage(errors, turn.usage, `${path}.usage`, nCivs);
  // PR #28 stores a per-turn war ledger; older frames omit it.
  if (turn.wars !== undefined) checkWars(errors, turn.wars, nCivs, `${path}.wars`);
}

function checkChronicle(errors, chronicle) {
  if (!needArr(errors, chronicle, 'chronicle')) return;
  chronicle.forEach((row, i) => {
    const path = `chronicle[${i}]`;
    if (!needObj(errors, row, path)) return;
    if (!isInt(row.from) || row.from < 0) push(errors, `${path}.from`, 'CHRONICLE_FROM', `${path}.from must be a non-negative integer`);
    if (!isInt(row.to) || row.to < 0) push(errors, `${path}.to`, 'CHRONICLE_TO', `${path}.to must be a non-negative integer`);
    if (isInt(row.from) && isInt(row.to) && row.to < row.from) {
      push(errors, path, 'CHRONICLE_SPAN', `${path}.to must be >= from`);
    }
    if (!isStr(row.text)) push(errors, `${path}.text`, 'CHRONICLE_TEXT', `${path}.text must be a string`);
  });
}

function checkWarCount(errors, war, path, key) {
  if (war[key] === undefined) return;
  if (!isInt(war[key]) || war[key] < 0) {
    push(errors, `${path}.${key}`, 'WAR_COUNT', `${path}.${key} must be a non-negative integer when present`);
  }
}

function checkWars(errors, wars, nCivs, root = 'wars') {
  if (!needArr(errors, wars, root)) return;
  wars.forEach((war, i) => {
    const path = `${root}[${i}]`;
    if (!needObj(errors, war, path)) return;
    if (!isInt(war.a) || war.a < 0 || war.a >= nCivs) push(errors, `${path}.a`, 'WAR_A', `${path}.a must be a civ index`);
    if (!isInt(war.b) || war.b < 0 || war.b >= nCivs) push(errors, `${path}.b`, 'WAR_B', `${path}.b must be a civ index`);
    if (isInt(war.a) && isInt(war.b) && war.a === war.b) {
      push(errors, path, 'WAR_SELF', `${path} must name two different civs`);
    }
    if (!isInt(war.start) || war.start < 0) push(errors, `${path}.start`, 'WAR_START', `${path}.start must be a non-negative integer`);
    if (war.end !== null && war.end !== undefined && (!isInt(war.end) || war.end < 0)) {
      push(errors, `${path}.end`, 'WAR_END', `${path}.end must be null or a non-negative integer`);
    }
    if (isInt(war.start) && isInt(war.end) && war.end < war.start) {
      push(errors, `${path}.end`, 'WAR_SPAN', `${path}.end must be >= start`);
    }
    for (const key of ['lossA', 'lossB', 'takenByA', 'takenByB']) checkWarCount(errors, war, path, key);
    if (war.betrayal !== undefined && typeof war.betrayal !== 'boolean') {
      push(errors, `${path}.betrayal`, 'WAR_BETRAYAL', `${path}.betrayal must be a boolean when present`);
    }
  });
}

/**
 * Validate a Veilfall replay object (in-memory or JSON.parse result).
 * Extra unknown fields are allowed so older and newer saves stay readable.
 */
export function validateReplay(data) {
  const errors = [];
  if (!needObj(errors, data, '$')) return { ok: false, errors, version: null };

  if (data.version !== REPLAY_SCHEMA_VERSION) {
    push(errors, 'version', 'VERSION', `version must be ${REPLAY_SCHEMA_VERSION}`);
  }
  if (data.id !== null && data.id !== undefined && !isStr(data.id)) {
    push(errors, 'id', 'ID', 'id must be a string or null');
  }
  if (data.seed !== undefined && !isFiniteNum(data.seed)) {
    push(errors, 'seed', 'SEED', 'seed must be a finite number when present');
  }
  if (data.demo !== undefined && typeof data.demo !== 'boolean') {
    push(errors, 'demo', 'DEMO', 'demo must be a boolean when present');
  }

  let n = 0, nCivs = 0, veilTurns = null;
  const meta = isObj(data.meta) ? data.meta : null;
  if (!meta) {
    push(errors, 'meta', 'TYPE_OBJECT', 'meta must be an object');
  } else {
    if (!isInt(meta.n) || meta.n < 1 || meta.n > MAX_MAP) {
      push(errors, 'meta.n', 'META_N', `meta.n must be an integer from 1 to ${MAX_MAP}`);
    } else {
      n = meta.n;
    }
    if (!isStr(meta.terrain)) {
      push(errors, 'meta.terrain', 'META_TERRAIN', 'meta.terrain must be a string');
    } else if (n && meta.terrain.length !== n * n) {
      push(errors, 'meta.terrain', 'META_TERRAIN_LENGTH', `meta.terrain length must be ${n * n}`);
    } else if (!TERRAIN_RE.test(meta.terrain)) {
      push(errors, 'meta.terrain', 'META_TERRAIN_CHARS', 'meta.terrain may only contain . f h d ^ ~ *');
    }

    if (!needObj(errors, meta.cfg, 'meta.cfg')) {
      veilTurns = null;
    } else if (!isInt(meta.cfg.veilTurns) || meta.cfg.veilTurns < 0) {
      push(errors, 'meta.cfg.veilTurns', 'CFG_VEIL', 'meta.cfg.veilTurns must be a non-negative integer');
    } else {
      veilTurns = meta.cfg.veilTurns;
    }

    if (!needArr(errors, meta.civs, 'meta.civs')) {
      nCivs = 0;
    } else if (meta.civs.length < 1 || meta.civs.length > MAX_CIVS) {
      push(errors, 'meta.civs', 'META_CIVS', `meta.civs must have 1 to ${MAX_CIVS} entries`);
      nCivs = meta.civs.length;
    } else {
      nCivs = meta.civs.length;
      meta.civs.forEach((civ, i) => checkCivMeta(errors, civ, `meta.civs[${i}]`));
    }
  }

  if (!needArr(errors, data.turns, 'turns') || data.turns.length === 0) {
    if (Array.isArray(data.turns) && data.turns.length === 0) {
      push(errors, 'turns', 'TURNS_EMPTY', 'turns must contain at least the opening frame');
    }
  } else if (n && nCivs) {
    data.turns.forEach((turn, i) => {
      checkTurn(errors, turn, `turns[${i}]`, { n, nCivs, veilTurns });
      if (isObj(turn) && isInt(turn.turn) && turn.turn !== i) {
        // Opening frame is turn 0; each later frame is the next tick/turn.
        const expect = i === 0 ? 0 : (isObj(data.turns[i - 1]) && isInt(data.turns[i - 1].turn) ? data.turns[i - 1].turn + 1 : i);
        if (turn.turn !== expect) {
          push(errors, `turns[${i}].turn`, 'INVARIANT_TURN_SEQ', `turns[${i}].turn must be ${expect}`);
        }
      }
    });
    if (isObj(data.turns[0]) && data.turns[0].turn !== 0) {
      push(errors, 'turns[0].turn', 'TURN_OPENING', 'turns[0].turn must be 0');
    }
  }

  if (data.winner !== null && data.winner !== undefined) {
    if (!needObj(errors, data.winner, 'winner')) {
      // already reported
    } else {
      if (!isInt(data.winner.idx) || data.winner.idx < 0 || data.winner.idx >= nCivs) {
        push(errors, 'winner.idx', 'WINNER_IDX', 'winner.idx must be a civ index');
      }
      if (data.winner.reason !== undefined && !isStr(data.winner.reason)) {
        push(errors, 'winner.reason', 'WINNER_REASON', 'winner.reason must be a string when present');
      }
    }
  }

  if (data.chronicle !== undefined) checkChronicle(errors, data.chronicle);
  if (data.wars !== undefined) checkWars(errors, data.wars, nCivs);
  if (data.paused !== undefined) {
    if (needObj(errors, data.paused, 'paused')) {
      if (data.paused.until !== undefined && !isStr(data.paused.until)) {
        push(errors, 'paused.until', 'PAUSED_UNTIL', 'paused.until must be a string when present');
      }
      if (data.paused.reason !== undefined && !isStr(data.paused.reason)) {
        push(errors, 'paused.reason', 'PAUSED_REASON', 'paused.reason must be a string when present');
      }
    }
  }
  if (data.narratorUsage !== undefined && data.narratorUsage !== null && !isObj(data.narratorUsage)) {
    push(errors, 'narratorUsage', 'NARRATOR_USAGE', 'narratorUsage must be an object or null when present');
  }

  return { ok: errors.length === 0, errors, version: data.version ?? null };
}

export function formatReplayErrors(result) {
  if (!result || result.ok) return 'replay is valid';
  return result.errors.map((e) => `${e.path}: ${e.message} [${e.code}]`).join('\n');
}

export function parseReplayJson(text) {
  if (typeof text !== 'string') {
    return { ok: false, data: null, errors: [{ path: '$', code: 'JSON_TEXT', message: 'replay JSON must be a string' }] };
  }
  try {
    const data = JSON.parse(text);
    const result = validateReplay(data);
    return { ...result, data };
  } catch (err) {
    return { ok: false, data: null, errors: [{ path: '$', code: 'JSON_PARSE', message: `invalid JSON: ${err.message}` }] };
  }
}

/** JSON serialize then parse. Drops `undefined` fields the same way a saved file does. */
export function roundtripReplay(data) {
  return JSON.parse(JSON.stringify(data));
}

/** True when stringify -> parse -> stringify is byte-identical. */
export function replayJsonStable(data) {
  const once = JSON.stringify(data);
  return once === JSON.stringify(JSON.parse(once));
}
