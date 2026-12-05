/**
 * Verses that are told inside more than one text (CONTRIBUTING section 1: one wording per verse).
 *
 * Each group names a reference, in the form of the English Study Edition, and the keys whose
 * text tells that verse. In every key of a group the verse stands as a sentence of its own that
 * ends with the reference, and that sentence is the same, word for word, in every key of the
 * group, in each language. `tests/unit/shared-wording.test.ts` fails when one of them drifts.
 *
 * Where a whole text tells a verse, another entry shows that text's own key instead of a copy
 * (for example `note.account.commission` shows `instruction.household.body`, Genesis 6:18), and
 * no group is needed.
 */

export interface SharedWording {
  /** The reference that ends the shared sentence, for example "Genesis 6:11". */
  readonly reference: string;
  /** Every key whose text tells this verse. */
  readonly keys: readonly string[];
}

export const sharedWordings: readonly SharedWording[] = [
  {
    reference: 'Genesis 6:11',
    keys: [
      'event.commission.intro',
      'failure.member_in_danger.body',
      'event.nephilim_event_1.body',
      'event.nephilim_event_2.body',
      'event.nephilim_event_3.body',
      'event.nephilim_event_4.body',
      'note.account.violence.body',
      'note.assumption.violence_events.body',
    ],
  },
  {
    reference: 'Genesis 6:4',
    keys: ['note.account.violence.body', 'note.assumption.violence_events.body'],
  },
  {
    reference: 'Genesis 6:22',
    keys: ['instruction.did_so.body', 'event.complete.body'],
  },
  {
    reference: '1 Peter 3:20',
    keys: ['failure.member_in_danger.body', 'note.account.eight.body'],
  },
  {
    reference: '2 Peter 2:5',
    keys: [
      'event.warn_reminder.body',
      'event.warn_reminder.first.body',
      'note.assumption.warning_shown.body',
      'note.account.preacher.body',
    ],
  },
  {
    reference: 'Genesis 4:22',
    keys: ['note.assumption.tools.body', 'note.assumption.smith.body', 'note.assumption.weapons.body'],
  },
  {
    reference: 'Matthew 24:38, 39',
    keys: ['note.assumption.settlement_people.body', 'note.assumption.trade.body'],
  },
];
