export type ContentKind = 'term' | 'instruction' | 'failure' | 'event' | 'response' | 'worship' | 'note';

export interface ContentItem {
  /** Unique id, for example `event.lamech_death`. */
  readonly id: string;
  readonly kind: ContentKind;
  /** Keys in `src/lang` whose text belongs to this item. */
  readonly textKeys: readonly string[];
  /** Scripture references, written in the form of the English Study Edition. */
  readonly references: readonly string[];
  /**
   * Where the item is shown, when that is not where its kind puts it. Without this field an
   * instruction panel is shown with the commission at the start. `complete`: shown only once the
   * ark is complete, as the closing text of tier 1, after `event.complete` (decision 68).
   */
  readonly placement?: 'complete';
}

/**
 * Every content item of the game, with its text keys and references.
 * Keys are written out in full so that `npm run strings` can find them.
 * Every item is `needs-check` until the maintainer clears it in `docs/content-check.md`.
 */
export const contentItems: readonly ContentItem[] = [
  // 1. Terms
  {
    id: 'term.members',
    kind: 'term',
    textKeys: [
      'member.noah',
      'member.noah_wife',
      'member.shem',
      'member.shem_wife',
      'member.ham',
      'member.ham_wife',
      'member.japheth',
      'member.japheth_wife',
      'couple.noah',
      'couple.shem',
      'couple.ham',
      'couple.japheth',
    ],
    references: ['Genesis 7:13'],
  },
  {
    id: 'term.seasons',
    kind: 'term',
    textKeys: ['season.sowing', 'season.growing', 'season.harvest', 'season.fallow'],
    references: [],
  },
  {
    id: 'term.stages',
    kind: 'term',
    textKeys: [
      'stage.frame',
      'stage.deck_1',
      'stage.deck_2',
      'stage.deck_3',
      'stage.deck_4',
      'stage.compartments',
      'stage.coating',
      'stage.window',
      'stage.door',
    ],
    references: ['Genesis 6:14-16'],
  },
  {
    id: 'term.design',
    kind: 'term',
    textKeys: [
      'design.section.hull',
      'design.section.decks',
      'design.section.compartments',
      'design.section.coating',
      'design.section.window',
      'design.section.door',
      'design.hull_material.label',
      'design.hull_material.option.resinous',
      'design.hull_material.option.any_wood',
      'design.hull_length.label',
      'design.hull_width.label',
      'design.hull_height.label',
      'design.deck_count.label',
      'design.compartments_layout.label',
      'design.compartments_layout.option.compartments',
      'design.compartments_layout.option.open_holds',
      'design.coating_sides.label',
      'design.coating_sides.option.inside',
      'design.coating_sides.option.outside',
      'design.coating_sides.option.both',
      'design.window_gap.label',
      'design.door_position.label',
      'design.door_position.option.side',
      'design.door_position.option.end',
      'design.door_position.option.top',
      'design.unit.cubits',
      'design.unit.cubit',
    ],
    references: ['Genesis 6:14-16'],
  },
  {
    id: 'term.resources',
    kind: 'term',
    textKeys: [
      'resource.logs',
      'resource.beams',
      'resource.raw_tar',
      'resource.pitch',
      'resource.larder',
      'resource.stores',
      'resource.stores.note',
    ],
    references: ['Genesis 6:14, 21'],
  },
  // Section 22 of the rules: the two sets of tools and the words for their condition (game assumptions,
  // `note.assumption.tools`, `note.assumption.tool_wear`).
  {
    id: 'term.tools',
    kind: 'term',
    textKeys: ['tools.felling', 'tools.shaping', 'tools.condition.sharp', 'tools.condition.worn', 'tools.condition.blunt'],
    references: [],
  },
  // Decisions 42 and 43: the smith's wares list. Weapons are shown and cannot be chosen.
  {
    id: 'term.smith',
    kind: 'term',
    textKeys: [
      'smith.title',
      'smith.repair.felling',
      'smith.repair.shaping',
      'smith.price',
      'smith.weapons',
      'smith.weapons.note',
    ],
    references: [],
  },
  {
    id: 'term.glossary',
    kind: 'term',
    textKeys: ['glossary.cubit', 'glossary.tar', 'glossary.resinous_wood', 'glossary.ark'],
    references: ['Genesis 6:14, 15'],
  },
  // The names of the nine regions are invented descriptions of the land (`note.assumption.map`).
  // `.name` is the label on the map; `.in` completes a sentence such as "violent men were seen …".
  {
    id: 'term.regions',
    kind: 'term',
    textKeys: [
      'region.home_valley.name',
      'region.home_valley.in',
      'region.western_woods.name',
      'region.western_woods.in',
      'region.northern_hills.name',
      'region.northern_hills.in',
      'region.southern_hills.name',
      'region.southern_hills.in',
      'region.upper_river.name',
      'region.upper_river.in',
      'region.lower_river.name',
      'region.lower_river.in',
      'region.river_bend.name',
      'region.river_bend.in',
      'region.eastern_plain.name',
      'region.eastern_plain.in',
      'region.far_uplands.name',
      'region.far_uplands.in',
    ],
    references: [],
  },

  // 2. Instruction panels
  {
    id: 'event.commission',
    kind: 'event',
    textKeys: ['event.commission.title', 'event.commission.intro'],
    references: ['Genesis 6:11', 'Genesis 6:13-18'],
  },
  {
    id: 'instruction.reason',
    kind: 'instruction',
    textKeys: ['instruction.reason.title', 'instruction.reason.body'],
    references: ['Genesis 6:13, 17'],
  },
  {
    id: 'instruction.hull',
    kind: 'instruction',
    textKeys: ['instruction.hull.title', 'instruction.hull.body'],
    references: ['Genesis 6:14, 15'],
  },
  {
    id: 'instruction.compartments',
    kind: 'instruction',
    textKeys: ['instruction.compartments.title', 'instruction.compartments.body'],
    references: ['Genesis 6:14'],
  },
  {
    id: 'instruction.coating',
    kind: 'instruction',
    textKeys: ['instruction.coating.title', 'instruction.coating.body'],
    references: ['Genesis 6:14'],
  },
  {
    id: 'instruction.decks',
    kind: 'instruction',
    textKeys: ['instruction.decks.title', 'instruction.decks.body'],
    references: ['Genesis 6:16'],
  },
  {
    id: 'instruction.window',
    kind: 'instruction',
    textKeys: ['instruction.window.title', 'instruction.window.body'],
    references: ['Genesis 6:16'],
  },
  {
    id: 'instruction.door',
    kind: 'instruction',
    textKeys: ['instruction.door.title', 'instruction.door.body'],
    references: ['Genesis 6:16'],
  },
  {
    id: 'instruction.household',
    kind: 'instruction',
    textKeys: ['instruction.household.title', 'instruction.household.body'],
    references: ['Genesis 6:18'],
  },
  {
    id: 'instruction.animals',
    kind: 'instruction',
    textKeys: ['instruction.animals.title', 'instruction.animals.body'],
    references: ['Genesis 6:19, 20'],
  },
  {
    id: 'instruction.food',
    kind: 'instruction',
    textKeys: ['instruction.food.title', 'instruction.food.body'],
    references: ['Genesis 6:21'],
  },
  // Decision 68: not among the instruction panels at the start. It closes tier 1, after
  // `event.complete`, and is the only text that tells Genesis 6:22 (one wording, one key).
  {
    id: 'instruction.did_so',
    kind: 'instruction',
    textKeys: ['instruction.did_so.title', 'instruction.did_so.body'],
    references: ['Genesis 6:22'],
    placement: 'complete',
  },

  // 3. Failures
  {
    id: 'failure.headline',
    kind: 'failure',
    textKeys: ['failure.headline'],
    references: ['Genesis 6:22'],
  },
  {
    id: 'failure.food_out',
    kind: 'failure',
    textKeys: ['failure.food_out.body'],
    references: ['Genesis 6:21'],
  },
  {
    id: 'failure.member_in_danger',
    kind: 'failure',
    textKeys: ['failure.member_in_danger.body'],
    references: ['Genesis 6:11', '1 Peter 3:20'],
  },
  {
    id: 'failure.design_mismatch',
    kind: 'failure',
    textKeys: ['failure.design_mismatch.body'],
    references: ['Genesis 6:14-16, 22'],
  },
  {
    id: 'failure.unity_lost',
    kind: 'failure',
    textKeys: ['failure.unity_lost.body'],
    references: [],
  },

  // 4. Events
  {
    id: 'event.nephilim_event_1',
    kind: 'event',
    textKeys: ['event.nephilim_event_1.title', 'event.nephilim_event_1.body'],
    references: ['Genesis 6:11'],
  },
  {
    id: 'event.nephilim_event_2',
    kind: 'event',
    textKeys: ['event.nephilim_event_2.title', 'event.nephilim_event_2.body'],
    references: ['Genesis 6:11'],
  },
  {
    id: 'event.nephilim_event_3',
    kind: 'event',
    textKeys: ['event.nephilim_event_3.title', 'event.nephilim_event_3.body'],
    references: ['Genesis 6:11'],
  },
  {
    id: 'event.nephilim_event_4',
    kind: 'event',
    textKeys: ['event.nephilim_event_4.title', 'event.nephilim_event_4.body'],
    references: ['Genesis 6:11'],
  },
  {
    id: 'event.lamech_death',
    kind: 'event',
    textKeys: ['event.lamech_death.title', 'event.lamech_death.body'],
    references: ['Genesis 5:28-31'],
  },
  {
    id: 'event.warn_reminder',
    kind: 'event',
    textKeys: ['event.warn_reminder.title', 'event.warn_reminder.body', 'event.warn_reminder.first.body'],
    references: ['2 Peter 2:5'],
  },
  {
    id: 'event.settlement_ridicule',
    kind: 'event',
    textKeys: [
      'event.settlement_ridicule.title',
      'event.settlement_ridicule.0.body',
      'event.settlement_ridicule.1.body',
      'event.settlement_ridicule.2.body',
    ],
    references: [],
  },
  {
    id: 'event.disagreement',
    kind: 'event',
    textKeys: [
      'event.disagreement.title',
      'event.disagreement.0.body',
      'event.disagreement.1.body',
      'event.disagreement.2.body',
    ],
    references: [],
  },
  {
    id: 'event.disagreement_resolved',
    kind: 'event',
    textKeys: ['event.disagreement_resolved.title', 'event.disagreement_resolved.body'],
    references: [],
  },
  // Decision 68: Genesis 6:22 is told by `instruction.did_so`, the panel shown right after this one.
  {
    id: 'event.complete',
    kind: 'event',
    textKeys: ['event.complete.title', 'event.complete.body'],
    references: [],
  },
  // Decision 46: told once, on the first visit to a smith. A dramatization; it cites no verse.
  {
    id: 'event.smith_offer',
    kind: 'event',
    textKeys: ['event.smith_offer.title', 'event.smith_offer.body'],
    references: [],
  },

  // 5. Responses to the warning
  {
    id: 'response.ridicule',
    kind: 'response',
    textKeys: ['response.ridicule.0', 'response.ridicule.1', 'response.ridicule.2'],
    // No verse says that people mocked Noah (docs/history-notes.md, A, question 8); the notes view
    // labels ridicule as a game assumption (`note.assumption.settlement_people`).
    references: [],
  },
  {
    id: 'response.indifference',
    kind: 'response',
    textKeys: ['response.indifference.0', 'response.indifference.1', 'response.indifference.2'],
    references: ['Matthew 24:38, 39'],
  },

  // 6. Worship evenings
  {
    id: 'worship.formats',
    kind: 'worship',
    textKeys: [
      'worship.title',
      'worship.format.account',
      'worship.format.retell',
      'worship.format.prayer',
      'worship.format.prepare',
    ],
    references: [],
  },
  {
    id: 'worship.topic.creation',
    kind: 'worship',
    textKeys: ['worship.topic.creation.title', 'worship.topic.creation.body'],
    references: ['Genesis 1'],
  },
  {
    id: 'worship.topic.garden',
    kind: 'worship',
    textKeys: ['worship.topic.garden.title', 'worship.topic.garden.body'],
    references: ['Genesis 2'],
  },
  {
    id: 'worship.topic.promise',
    kind: 'worship',
    textKeys: ['worship.topic.promise.title', 'worship.topic.promise.body'],
    references: ['Genesis 3:14, 15'],
  },
  {
    id: 'worship.topic.abel',
    kind: 'worship',
    textKeys: ['worship.topic.abel.title', 'worship.topic.abel.body'],
    references: ['Genesis 4:2-10'],
  },
  {
    id: 'worship.topic.enoch',
    kind: 'worship',
    textKeys: ['worship.topic.enoch.title', 'worship.topic.enoch.body'],
    references: ['Genesis 5:21-24', 'Jude 14, 15'],
  },
  {
    id: 'worship.topic.ark_instructions',
    kind: 'worship',
    textKeys: ['worship.topic.ark_instructions.title', 'worship.topic.ark_instructions.body'],
    references: ['Genesis 6:14-22'],
  },
  {
    id: 'worship.prayer',
    kind: 'worship',
    textKeys: ['worship.prayer.body'],
    references: [],
  },
  {
    id: 'worship.prepare.ridicule',
    kind: 'worship',
    textKeys: ['worship.prepare.ridicule.body'],
    references: [],
  },
  {
    id: 'worship.prepare.violence',
    kind: 'worship',
    textKeys: ['worship.prepare.violence.body'],
    references: [],
  },

  // 7. Notes view
  {
    id: 'note.intro',
    kind: 'note',
    textKeys: ['note.intro.title', 'note.intro.body'],
    references: [],
  },
  {
    id: 'note.independent',
    kind: 'note',
    textKeys: ['note.independent.title', 'note.independent.body'],
    references: [],
  },
  {
    id: 'note.account.violence',
    kind: 'note',
    textKeys: ['note.account.violence.title', 'note.account.violence.body'],
    references: ['Genesis 6:4, 11, 12'],
  },
  {
    id: 'note.account.commission',
    kind: 'note',
    // Shows the panel's own text for Genesis 6:18, then what the entry adds (one wording per verse).
    textKeys: ['note.account.commission.title', 'instruction.household.body', 'note.account.commission.body'],
    references: ['Genesis 6:18'],
  },
  // One wording per verse (CONTRIBUTING section 1; decision 26): for Genesis 6:14-21 these entries
  // show the instruction panels' own texts. The notes view shows the first key as the entry's title
  // and every further key as a paragraph, in the order listed. An entry's own body key comes last
  // and holds only what the entry adds (the size in metres, the second reading of the window,
  // Genesis 7:2, 3).
  {
    id: 'note.account.size',
    kind: 'note',
    textKeys: ['note.account.size.title', 'instruction.hull.body', 'note.account.size.body'],
    references: ['Genesis 6:14, 15'],
  },
  {
    id: 'note.account.materials',
    kind: 'note',
    textKeys: ['note.account.materials.title', 'instruction.compartments.body', 'instruction.coating.body'],
    references: ['Genesis 6:14'],
  },
  {
    id: 'note.account.decks_window_door',
    kind: 'note',
    textKeys: [
      'note.account.decks_window_door.title',
      'instruction.decks.body',
      'instruction.window.body',
      'instruction.door.body',
      'note.account.decks_window_door.body',
    ],
    references: ['Genesis 6:16'],
  },
  {
    id: 'note.account.food',
    kind: 'note',
    textKeys: ['note.account.food.title', 'instruction.food.body'],
    references: ['Genesis 6:21'],
  },
  {
    id: 'note.account.animals',
    kind: 'note',
    textKeys: ['note.account.animals.title', 'instruction.animals.body', 'note.account.animals.body'],
    references: ['Genesis 6:19, 20', 'Genesis 7:1, 4, 10', 'Genesis 7:2, 3'],
  },
  {
    id: 'note.account.preacher',
    kind: 'note',
    textKeys: ['note.account.preacher.title', 'note.account.preacher.body'],
    references: ['2 Peter 2:5', 'Hebrews 11:7'],
  },
  {
    id: 'note.account.eight',
    kind: 'note',
    textKeys: ['note.account.eight.title', 'note.account.eight.body'],
    references: ['1 Peter 3:20', 'Genesis 7:13'],
  },
  {
    id: 'note.assumption.map',
    kind: 'note',
    textKeys: ['note.assumption.map.title', 'note.assumption.map.body'],
    references: [],
  },
  {
    id: 'note.assumption.exploring',
    kind: 'note',
    textKeys: ['note.assumption.exploring.title', 'note.assumption.exploring.body'],
    references: [],
  },
  {
    id: 'note.assumption.settlement_fields',
    kind: 'note',
    textKeys: ['note.assumption.settlement_fields.title', 'note.assumption.settlement_fields.body'],
    references: [],
  },
  {
    id: 'note.assumption.seasons',
    kind: 'note',
    textKeys: ['note.assumption.seasons.title', 'note.assumption.seasons.body'],
    references: [],
  },
  {
    id: 'note.assumption.tasks',
    kind: 'note',
    textKeys: ['note.assumption.tasks.title', 'note.assumption.tasks.body'],
    references: [],
  },
  {
    id: 'note.assumption.all_work',
    kind: 'note',
    textKeys: ['note.assumption.all_work.title', 'note.assumption.all_work.body'],
    references: [],
  },
  {
    id: 'note.assumption.skills',
    kind: 'note',
    textKeys: ['note.assumption.skills.title', 'note.assumption.skills.body'],
    references: [],
  },
  {
    id: 'note.assumption.practice',
    kind: 'note',
    textKeys: ['note.assumption.practice.title', 'note.assumption.practice.body'],
    references: [],
  },
  {
    id: 'note.assumption.amounts',
    kind: 'note',
    textKeys: ['note.assumption.amounts.title', 'note.assumption.amounts.body'],
    references: [],
  },
  // Decision 91; docs/tier1-rules.md, sections 7 and 8. Genesis 6:14-16 is cited, not told again.
  {
    id: 'note.assumption.build_order',
    kind: 'note',
    textKeys: ['note.assumption.build_order.title', 'note.assumption.build_order.body'],
    references: ['Genesis 6:14-16'],
  },
  // docs/tier1-rules.md, section 17, item 35; decision 79. Genesis 6:15 is cited, not told again.
  {
    id: 'note.assumption.building_site',
    kind: 'note',
    textKeys: ['note.assumption.building_site.title', 'note.assumption.building_site.body'],
    references: ['Genesis 6:15'],
  },
  {
    id: 'note.assumption.design_options',
    kind: 'note',
    textKeys: ['note.assumption.design_options.title', 'note.assumption.design_options.body'],
    references: [],
  },
  {
    id: 'note.assumption.forest',
    kind: 'note',
    textKeys: ['note.assumption.forest.title', 'note.assumption.forest.body'],
    references: [],
  },
  {
    id: 'note.assumption.food',
    kind: 'note',
    textKeys: ['note.assumption.food.title', 'note.assumption.food.body'],
    references: ['Genesis 6:21'],
  },
  {
    id: 'note.assumption.unsafe_regions',
    kind: 'note',
    textKeys: ['note.assumption.unsafe_regions.title', 'note.assumption.unsafe_regions.body'],
    references: [],
  },
  {
    id: 'note.assumption.violence_rising',
    kind: 'note',
    textKeys: ['note.assumption.violence_rising.title', 'note.assumption.violence_rising.body'],
    references: [],
  },
  {
    id: 'note.assumption.violence_events',
    kind: 'note',
    textKeys: ['note.assumption.violence_events.title', 'note.assumption.violence_events.body'],
    references: ['Genesis 6:4, 11'],
  },
  // Decisions 75 and 76; docs/history-notes.md, C2 and D (point 2, D2). Genesis 6:4 in its shared wording.
  {
    id: 'note.assumption.nephilim_shown',
    kind: 'note',
    textKeys: ['note.assumption.nephilim_shown.title', 'note.assumption.nephilim_shown.body'],
    references: ['Genesis 6:4'],
  },
  {
    id: 'note.assumption.settlement_people',
    kind: 'note',
    textKeys: ['note.assumption.settlement_people.title', 'note.assumption.settlement_people.body'],
    references: ['Matthew 24:38, 39'],
  },
  {
    id: 'note.assumption.warning_shown',
    kind: 'note',
    textKeys: ['note.assumption.warning_shown.title', 'note.assumption.warning_shown.body'],
    references: ['2 Peter 2:5'],
  },
  {
    id: 'note.assumption.warning_reminder',
    kind: 'note',
    textKeys: ['note.assumption.warning_reminder.title', 'note.assumption.warning_reminder.body'],
    references: [],
  },
  {
    id: 'note.assumption.unity',
    kind: 'note',
    textKeys: ['note.assumption.unity.title', 'note.assumption.unity.body'],
    references: [],
  },
  {
    id: 'note.assumption.rest_comfort',
    kind: 'note',
    textKeys: ['note.assumption.rest_comfort.title', 'note.assumption.rest_comfort.body'],
    references: [],
  },
  {
    id: 'note.assumption.family_worship',
    kind: 'note',
    textKeys: ['note.assumption.family_worship.title', 'note.assumption.family_worship.body'],
    references: [],
  },
  // Decisions 60 and 64; docs/tier1-rules.md, sections 12 and 13.
  {
    id: 'note.assumption.prepared',
    kind: 'note',
    textKeys: ['note.assumption.prepared.title', 'note.assumption.prepared.body'],
    references: [],
  },
  {
    id: 'note.assumption.accounts_known',
    kind: 'note',
    textKeys: ['note.assumption.accounts_known.title', 'note.assumption.accounts_known.body'],
    references: [],
  },
  {
    id: 'note.assumption.disagreements',
    kind: 'note',
    textKeys: ['note.assumption.disagreements.title', 'note.assumption.disagreements.body'],
    references: [],
  },
  {
    id: 'note.assumption.lamech_timing',
    kind: 'note',
    textKeys: ['note.assumption.lamech_timing.title', 'note.assumption.lamech_timing.body'],
    references: ['Genesis 5:31'],
  },
  {
    id: 'note.assumption.restart',
    kind: 'note',
    textKeys: ['note.assumption.restart.title', 'note.assumption.restart.body'],
    references: [],
  },
  {
    id: 'note.assumption.tar_boiled',
    kind: 'note',
    textKeys: ['note.assumption.tar_boiled.title', 'note.assumption.tar_boiled.body'],
    references: ['Genesis 6:14'],
  },
  {
    id: 'note.assumption.tools',
    kind: 'note',
    textKeys: ['note.assumption.tools.title', 'note.assumption.tools.body'],
    references: ['Genesis 4:22'],
  },
  // Decision 74. No verse and no reason for the tones are given (beyond tier 1 and the decision).
  {
    id: 'note.assumption.family_look',
    kind: 'note',
    textKeys: ['note.assumption.family_look.title', 'note.assumption.family_look.body'],
    references: [],
  },
  {
    id: 'note.assumption.clothing',
    kind: 'note',
    textKeys: ['note.assumption.clothing.title', 'note.assumption.clothing.body'],
    references: [],
  },
  // Rests on `docs/history-notes.md`, B6: the sources read describe houses of ancient Israel, not of Noah's time.
  {
    id: 'note.assumption.houses',
    kind: 'note',
    textKeys: ['note.assumption.houses.title', 'note.assumption.houses.body'],
    references: [],
  },
  // The yard at the home in the title picture (docs/history-notes.md, B6). The sheep there (decision 186) are told in
  // `note.assumption.title_picture_sheep` (step 31a), not here. No verse is told.
  {
    id: 'note.assumption.title_picture',
    kind: 'note',
    textKeys: ['note.assumption.title_picture.title', 'note.assumption.title_picture.body'],
    references: [],
  },
  {
    id: 'note.assumption.tree',
    kind: 'note',
    textKeys: ['note.assumption.tree.title', 'note.assumption.tree.body'],
    references: ['Genesis 6:14'],
  },
  {
    id: 'note.assumption.roof_window',
    kind: 'note',
    textKeys: ['note.assumption.roof_window.title', 'note.assumption.roof_window.body'],
    references: ['Genesis 6:16'],
  },
  // Decision 237: the fodder troughs with hay and the tether posts drawn in the open holds (`open_holds` in
  // `tools/blender/models_ark.py`). Genesis 6:14, 19-21 is cited, not told again; the open holds themselves are
  // labelled by `note.assumption.design_options`.
  {
    id: 'note.assumption.hold_fittings',
    kind: 'note',
    textKeys: ['note.assumption.hold_fittings.title', 'note.assumption.hold_fittings.body'],
    references: ['Genesis 6:14, 19-21'],
  },
  // CONTRIBUTING section 4 (no rudder or sail: the lead's reading of docs/history-notes.md, B1);
  // decision 17 (no keel, no pointed bow). Genesis 6:14-16 is cited, not told again.
  {
    id: 'note.assumption.ark_shape',
    kind: 'note',
    textKeys: ['note.assumption.ark_shape.title', 'note.assumption.ark_shape.body'],
    references: ['Genesis 6:14-16'],
  },
  // The entrance's frame and leaf on the map, and its ramp where it is in a wall (side or end; none on top). Genesis 6:16 in the panel's own text; Genesis 7:16 cited only.
  {
    id: 'note.assumption.entrance',
    kind: 'note',
    textKeys: ['note.assumption.entrance.title', 'instruction.door.body', 'note.assumption.entrance.body'],
    references: ['Genesis 6:16', 'Genesis 7:16'],
  },
  // Decision 134: corner timbers and the blocks the hull rests on while it is built. The roof's lip stands in
  // `note.assumption.roof_window`, the entrance's frame and ramp in `note.assumption.entrance`. Genesis 6:14-16 is cited only.
  {
    id: 'note.assumption.ark_details',
    kind: 'note',
    textKeys: ['note.assumption.ark_details.title', 'note.assumption.ark_details.body'],
    references: ['Genesis 6:14-16'],
  },
  {
    id: 'note.assumption.building_time',
    kind: 'note',
    textKeys: ['note.assumption.building_time.title', 'note.assumption.building_time.body'],
    references: [],
  },
  // Decision 47; docs/history-notes.md, A, question 1. Luke 17:28 is cited for buying and selling, never Luke 17:27.
  {
    id: 'note.assumption.trade',
    kind: 'note',
    textKeys: ['note.assumption.trade.title', 'note.assumption.trade.body'],
    references: ['Matthew 24:38, 39', 'Luke 17:27, 28'],
  },
  // docs/history-notes.md, C5.
  {
    id: 'note.assumption.smith',
    kind: 'note',
    textKeys: ['note.assumption.smith.title', 'note.assumption.smith.body'],
    references: ['Genesis 4:22'],
  },
  // Decision 43; docs/history-notes.md, C5. No 1980 article, no tradition, no link to Lamech's words.
  {
    id: 'note.assumption.weapons',
    kind: 'note',
    textKeys: ['note.assumption.weapons.title', 'note.assumption.weapons.body'],
    references: ['Genesis 4:22'],
  },
  {
    id: 'note.assumption.tool_wear',
    kind: 'note',
    textKeys: ['note.assumption.tool_wear.title', 'note.assumption.tool_wear.body'],
    references: [],
  },
  // Decision 40; docs/history-notes.md, B7.
  {
    id: 'note.assumption.tents',
    kind: 'note',
    textKeys: ['note.assumption.tents.title', 'note.assumption.tents.body'],
    references: ['Genesis 4:20'],
  },
  // Decision 102 and step 26e: the settlements' stone pens with sheep and goats, and the cattle and a billy goat
  // grazing beside them near the herder (art/herds.ts, art/cattle.ts). Genesis 4:2, 20 is cited, not told again:
  // Abel's work is told in `worship.topic.abel`, Genesis 4:20 in `note.assumption.tents`, to which the entry points.
  {
    id: 'note.assumption.pens_herds',
    kind: 'note',
    textKeys: ['note.assumption.pens_herds.title', 'note.assumption.pens_herds.body'],
    references: ['Genesis 4:2, 20'],
  },
  // Decision 120; docs/history-notes.md, C5 (Jubal, Genesis 4:21). The other instruments are the game's choice.
  {
    id: 'note.assumption.music',
    kind: 'note',
    textKeys: ['note.assumption.music.title', 'note.assumption.music.body'],
    references: ['Genesis 4:21'],
  },
  // Decision 50.
  {
    id: 'note.assumption.stores_water',
    kind: 'note',
    textKeys: ['note.assumption.stores_water.title', 'note.assumption.stores_water.body'],
    references: ['Genesis 6:21'],
  },
  // Decision 51.
  {
    id: 'note.assumption.storing_late',
    kind: 'note',
    textKeys: ['note.assumption.storing_late.title', 'note.assumption.storing_late.body'],
    references: [],
  },
  // The game in real time: docs/rtwp-rules.md, section 21, entries 39 to 47, with the numbers of src/sim/data/rt.ts.
  // Where an entry sets the game against the account, it names Genesis 6 and 7, the chapters read for it.
  {
    id: 'note.assumption.time_lapse',
    kind: 'note',
    textKeys: ['note.assumption.time_lapse.title', 'note.assumption.time_lapse.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  {
    id: 'note.assumption.standing_roles',
    kind: 'note',
    textKeys: ['note.assumption.standing_roles.title', 'note.assumption.standing_roles.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  {
    id: 'note.assumption.work_zones',
    kind: 'note',
    textKeys: ['note.assumption.work_zones.title', 'note.assumption.work_zones.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  {
    id: 'note.assumption.walking',
    kind: 'note',
    textKeys: ['note.assumption.walking.title', 'note.assumption.walking.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  // Points to `note.assumption.warning_shown` for the warning and tells no verse.
  {
    id: 'note.assumption.errands',
    kind: 'note',
    textKeys: ['note.assumption.errands.title', 'note.assumption.errands.body'],
    references: [],
  },
  // Decisions 159, 169 to 172, 197; points to `note.assumption.family_worship` for the lasting principles.
  {
    id: 'note.assumption.standing_routine',
    kind: 'note',
    textKeys: ['note.assumption.standing_routine.title', 'note.assumption.standing_routine.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  // Decisions 160, 174, 194; the window of THREAT_WINDOW_SEASONS, told by the calendar, never in seconds.
  {
    id: 'note.assumption.alert_and_recall',
    kind: 'note',
    textKeys: ['note.assumption.alert_and_recall.title', 'note.assumption.alert_and_recall.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  {
    id: 'note.assumption.pause_and_speed',
    kind: 'note',
    textKeys: ['note.assumption.pause_and_speed.title', 'note.assumption.pause_and_speed.body'],
    references: [],
  },
  // Names no plant: which plants are shown is checked as a fact before they are drawn (docs/rtwp-plan.md, section 5).
  {
    id: 'note.assumption.landscape',
    kind: 'note',
    textKeys: ['note.assumption.landscape.title', 'note.assumption.landscape.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
  // Decision 186: the sheep at the family's home in the title picture.
  {
    id: 'note.assumption.title_picture_sheep',
    kind: 'note',
    textKeys: ['note.assumption.title_picture_sheep.title', 'note.assumption.title_picture_sheep.body'],
    references: ['Genesis 6', 'Genesis 7'],
  },
];
