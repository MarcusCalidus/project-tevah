/**
 * Every id family of the simulation, taken from its own frozen lists, and the line each one becomes.
 * Shared by `keys.test.ts` (English) and `keys-de.test.ts` (German).
 */
import { setLanguage } from '../../../src/i18n/index.ts';
import type { TextKey } from '../../../src/i18n/index.ts';
import * as keys from '../../../src/i18n/keys.ts';
import type { EventParams, Line, ReportParams } from '../../../src/i18n/keys.ts';
import * as controller from '../../../src/app/controller/index.ts';
import { controllerRefusalKey, loadNoticeKey, savingKey, statusKey } from '../../../src/ui/controller-keys.ts';
import * as sim from '../../../src/sim/index.ts';
import type { EventId, ReportId } from '../../../src/sim/index.ts';

export interface Case {
  readonly name: string;
  readonly line: Line;
}

const plain = (name: string, key: TextKey): Case => ({ name, line: { key } });

/** Cases for every id of the families that map to one key each. */
export function keyCases(): Case[] {
  const out: Case[] = [];
  for (const id of sim.MEMBERS) out.push(plain(`member ${id}`, keys.memberKey(id)));
  for (const id of sim.HUSBANDS) out.push(plain(`couple ${id}`, keys.coupleKey(id)));
  for (const id of sim.RESOURCES) out.push(plain(`resource ${id}`, keys.resourceKey(id)));
  for (const id of sim.MATERIALS) out.push(plain(`material ${id}`, keys.materialKey(id)));
  for (const id of sim.CARGOS) out.push(plain(`cargo ${id}`, keys.cargoKey(id)));
  out.push(plain('stores note', keys.STORES_NOTE_KEY));
  for (const id of sim.SEASONS) out.push(plain(`season ${id}`, keys.seasonKey(id)));
  for (const id of sim.STAGES) out.push(plain(`stage ${id}`, keys.stageKey(id)));
  for (const id of sim.DESIGN_SECTIONS) out.push(plain(`section ${id}`, keys.sectionKey(id)));
  for (const id of sim.REGIONS) {
    out.push(plain(`region name ${id}`, keys.regionNameKey(id)));
    out.push(plain(`region in ${id}`, keys.regionInKey(id)));
  }
  for (const id of [...sim.REGION_STATUSES, 'unexplored'] as const) {
    out.push(plain(`region state ${id}`, keys.regionStateKey(id)));
    out.push(plain(`region state hint ${id}`, keys.regionStateHintKey(id)));
  }
  for (const id of sim.TERRAINS) out.push(plain(`terrain ${id}`, keys.terrainKey(id)));
  for (const id of sim.TASKS) out.push(plain(`order ${id}`, keys.orderKey(id)));
  for (const id of sim.SKILLS) {
    out.push(plain(`skill ${id}`, keys.skillKey(id)));
    out.push(plain(`skill effect ${id}`, keys.skillEffectKey(id)));
  }
  for (const id of sim.SKILL_BRANCHES) out.push(plain(`skill branch ${id}`, keys.skillBranchKey(id)));
  out.push(plain('unity title', keys.UNITY_TITLE_KEY));
  for (const id of sim.UNITY_WORDS) {
    out.push(plain(`unity ${id}`, keys.unityKey(id)));
    out.push(plain(`unity hint ${id}`, keys.unityHintKey(id)));
  }
  for (const id of sim.TOOL_SETS) {
    out.push(plain(`tool set ${id}`, keys.toolSetKey(id)));
    out.push(plain(`smith repair ${id}`, keys.smithRepairKey(id)));
  }
  for (const id of sim.TOOL_CONDITIONS) out.push(plain(`tool condition ${id}`, keys.toolConditionKey(id)));
  for (const id of sim.DESIGN_PARAMETER_IDS) out.push(plain(`design parameter ${id}`, keys.designParameterKey(id)));
  for (const id of sim.WORSHIP_FORMATS) out.push(plain(`worship format ${id}`, keys.worshipFormatKey(id)));
  out.push(plain('worship title', keys.WORSHIP_TITLE_KEY));
  for (const id of sim.WORSHIP_TOPICS) {
    out.push(plain(`worship topic ${id} title`, keys.worshipTopicKeys(id).title));
    out.push(plain(`worship topic ${id} body`, keys.worshipTopicKeys(id).body));
  }
  for (const id of sim.PREPARE_TOPICS) {
    out.push(plain(`prepare topic ${id} title`, keys.prepareTopicKeys(id).title));
    out.push(plain(`prepare topic ${id} body`, keys.prepareTopicKeys(id).body));
  }
  out.push(plain('failure headline', keys.FAILURE_HEADLINE_KEY));
  for (const id of sim.FAILURES) out.push(plain(`failure ${id}`, keys.failureBodyKey(id)));
  for (const id of sim.REFUSAL_REASONS) out.push(plain(`refusal ${id}`, keys.refusalKey(id)));
  for (const id of sim.DESIGN_REFUSALS) out.push(plain(`design refusal ${id}`, keys.designRefusalKey(id)));
  for (const id of sim.SEASON_REFUSALS) out.push(plain(`season refusal ${id}`, keys.seasonRefusalKey(id)));
  for (const id of sim.LOAD_REFUSALS) out.push(plain(`load refusal ${id}`, keys.loadRefusalKey(id)));
  for (const id of controller.CONTROLLER_REFUSALS) out.push(plain(`controller refusal ${id}`, controllerRefusalKey(id)));
  for (const id of controller.LOAD_NOTICES) out.push(plain(`load notice ${id}`, loadNoticeKey(id)));
  for (const id of controller.STATUS_KINDS) out.push(plain(`status ${id}`, statusKey(id)));
  for (const id of controller.SAVING_STATUSES) out.push(plain(`saving ${id}`, savingKey(id)));
  // The forecast's flag `severalWarnUnprepared` (decision 64) becomes this note.
  out.push(plain('forecast note several_warn_unprepared', keys.forecastNoteKey('several_warn_unprepared')));
  for (const kind of sim.WARN_RESPONSE_KINDS) {
    for (let variant = 0; variant < sim.VARIANT_COUNT; variant++) {
      // A response takes the member who warned.
      out.push({ name: `response ${kind} ${variant}`, line: { key: keys.responseKey(kind, variant), params: { member: 'x' } } });
    }
  }
  return out;
}

/** Every option of every design parameter. Deck counts show as a bare number and have no line. */
export function designOptionCases(): Case[] {
  const out: Case[] = [];
  for (const parameter of sim.DESIGN_PARAMETERS) {
    for (const option of parameter.options) {
      const found = keys.designOptionLine(parameter.id, option);
      if (found) out.push({ name: `design option ${parameter.id} ${String(option)}`, line: found });
    }
  }
  return out;
}

/** Report entries with parameters as the simulation sends them: at least one per id, each cargo, each reason. */
export const REPORT_SAMPLES: { readonly [K in ReportId]: readonly ReportParams[K][] } = {
  order_refused: sim.REFUSAL_REASONS.flatMap((reason) => sim.TASKS.map((task) => ({ member: 'noah_wife' as const, task, reason }))),
  explored: [{ member: 'shem', hexes: 14 }],
  felled: [{ member: 'ham', hex: 3, logs: 12.5 }],
  hauled: sim.CARGOS.map((cargo) => ({ member: 'japheth' as const, hex: 4, cargo, amount: 20 })),
  hewn: [{ member: 'noah', beams: 9 }],
  gathered_tar: [{ member: 'shem_wife', hex: 5, raw_tar: 7 }],
  boiled_tar: [{ member: 'ham_wife', pitch: 6 }],
  joined: sim.STAGES.map((stage) => ({ member: 'noah' as const, stage, beams: 11 })),
  coated: [{ member: 'japheth_wife', pitch: 4 }],
  sown: [{ member: 'noah', hex: 6, amount: 5 }],
  tended: [{ member: 'noah', hex: 6, amount: 3 }],
  harvested: [{ member: 'shem', hex: 6, food: 18 }],
  stored: [{ member: 'ham', food: 30 }],
  warned: [{ member: 'japheth', hex: 7 }],
  stayed: sim.MEMBERS.map((member) => ({ member })),
  tools_repaired: sim.TOOL_SETS.map((set) => ({ member: 'shem' as const, set, food: 6 })),
  tools_unpaid: sim.TOOL_SETS.map((set) => ({ member: 'shem' as const, set, price: 6 })),
  tools_worn: sim.TOOL_SETS.flatMap((set) => (['worn', 'blunt'] as const).map((condition) => ({ set, condition }))),
  stage_finished: sim.STAGES.map((stage) => ({ stage })),
  section_passed: sim.DESIGN_SECTIONS.map((section) => ({ section })),
  skill_learned: sim.SKILLS.map((skill) => ({ skill })),
  skill_progress: sim.SKILLS.map((skill) => ({ skill, points: 3, cost: 8 })),
  food_eaten: [{ larder: 8, stores: 0 }],
  food_spoiled: [{ larder: 4.5, stores: 1 }],
  fields_cleared: [{}],
  region_threatened: sim.REGIONS.map((region) => ({ region })),
  region_unsafe: sim.REGIONS.map((region) => ({ region })),
  region_safe: sim.REGIONS.map((region) => ({ region })),
  unity_word: sim.UNITY_WORDS.map((word) => ({ word })),
};

const variants = [0, 1, 2] as const;

/** Events with parameters as the simulation sends them. */
export const EVENT_SAMPLES: { readonly [K in EventId]: readonly EventParams[K][] } = {
  commission: [{}],
  worship: [
    ...sim.WORSHIP_TOPICS.flatMap((topic) => (['account', 'retell'] as const).map((format) => ({ format, topic }))),
    { format: 'prayer' },
    ...sim.PREPARE_TOPICS.map((topic) => ({ format: 'prepare' as const, topic })),
  ],
  warn_response: sim.WARN_RESPONSE_KINDS.flatMap((kind) => variants.map((variant) => ({ kind, variant, hex: 2, member: 'ham_wife' as const }))),
  settlement_ridicule: variants.map((variant) => ({ variant })),
  disagreement: variants.map((variant) => ({ variant, couple_a: 'noah' as const, couple_b: 'japheth' as const })),
  disagreement_resolved: [{ couple_a: 'shem', couple_b: 'ham' }],
  nephilim_event_1: sim.REGIONS.map((region) => ({ region })),
  nephilim_event_2: sim.REGIONS.map((region) => ({ region })),
  nephilim_event_3: sim.REGIONS.map((region) => ({ region })),
  nephilim_event_4: sim.REGIONS.map((region) => ({ region })),
  lamech_death: [{}],
  warn_reminder: [{ ever_warned: true }, { ever_warned: false }],
  smith_offer: [{}],
  complete: [{}],
};

/** Cases for every report entry and event sample, a failure per id, and the forecast notes. Call in the language under test. */
export function paramCases(): Case[] {
  const out: Case[] = [];
  for (const id of sim.REPORT_IDS) {
    for (const params of REPORT_SAMPLES[id] as readonly unknown[]) {
      out.push({ name: `report ${id}`, line: keys.describeReport({ id, params: params as ReportParams[typeof id] }) });
    }
  }
  for (const id of sim.EVENT_IDS) {
    for (const params of EVENT_SAMPLES[id] as readonly unknown[]) {
      const lines = keys.describeEvent({ id, params: params as EventParams[typeof id] });
      out.push({ name: `event ${id} title`, line: lines.title });
      out.push({ name: `event ${id} body`, line: lines.body });
    }
  }
  const failures: sim.Failure[] = [
    { id: 'food_out', params: { needed: 8, available: 3.5 } },
    { id: 'member_in_danger', params: { member: 'ham', region: 'far_uplands', count: 2 } },
    { id: 'design_mismatch', params: { section: 'hull' } },
    { id: 'unity_lost', params: {} },
  ];
  for (const failure of failures) {
    keys.describeFailure(failure).forEach((line, index) => out.push({ name: `failure ${failure.id} line ${index}`, line }));
  }
  const stages = [
    null,
    { stage: 'frame' as const, material: 'beams' as const, amount: null, built: 0, remaining: null, designMissing: ['hull' as const, 'door' as const] },
    { stage: 'frame' as const, material: 'beams' as const, amount: 100, built: 20, remaining: 80, designMissing: [] },
    { stage: 'coating' as const, material: 'pitch' as const, amount: 100, built: 20, remaining: 80, designMissing: [] },
    { stage: 'door' as const, material: 'beams' as const, amount: 10, built: 10, remaining: 0, designMissing: [] },
  ];
  for (const stage of stages) {
    for (const lastsToHarvest of [true, false]) {
      for (const yearsLeft of [null, 12.5]) {
        keys
          .forecastNotes({
            foodLastsToHarvest: lastsToHarvest,
            foodSeasons: 3,
            foodSeasonsWithCrop: 5,
            expectedCrop: 10,
            wornTools: sim.TOOL_SETS.map((set) => ({ set, condition: 'blunt' as const })),
            // With and without the note for warning unprepared (decision 64).
            severalWarnUnprepared: lastsToHarvest,
            stage,
            yearsLeft,
          })
          .forEach((line, index) => out.push({ name: `forecast note ${index}`, line }));
      }
    }
  }
  return out;
}

/** Runs `run` in a language and puts the language back. */
export function inLanguage<T>(language: 'en' | 'de', run: () => T): T {
  setLanguage(language);
  try {
    return run();
  } finally {
    setLanguage('en');
  }
}
