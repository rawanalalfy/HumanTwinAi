/**
 * The privacy notice (NFR09), in plain words. Every sentence describes what the code does today; change it in the
 * same commit as the behaviour it describes. The server's deletion answer carries the same version.
 */
export const PRIVACY_VERSION = '2026-12-20';

export type Section = { title: string; lines: string[] };

export const PRIVACY: Section[] = [
  {
    title: 'What HumanTwin keeps',
    lines: [
      'What you enter: your profile, allergies, health conditions, medicines, goals, lab results, meals, sleep, stress, steps, exercise and weight.',
      'Meal photos you take, until you delete the meal, the draft or your account.',
      'What the app works out from them: daily totals, your twin versions, meal suggestions with their checks, and Twin Lab comparisons.',
    ],
  },
  {
    title: 'Why',
    lines: [
      'Only to show you your own records, check meals against them and run the simulations you ask for.',
      'Nothing is sold, used for advertising or shared with anyone you have not chosen.',
    ],
  },
  {
    title: 'Where it is kept',
    lines: [
      'On the HumanTwin server. Photos are kept in private storage, apart from your records, and open only through a link that expires within minutes.',
      'Health records and passwords are never written to the server logs.',
    ],
  },
  {
    title: 'Who can see it',
    lines: [
      'Only you, unless you share with a dietitian. A dietitian sees only the parts you tick, and loses access the moment you end sharing or delete your account.',
      'To read a meal photo or a typed sentence, the app uses a language model. It receives only the photo or the sentence, never your name, email or other records. Depending on how the service is set up, that model runs on the HumanTwin server or at Groq.',
    ],
  },
  {
    title: 'How long',
    lines: [
      'Until you delete it. A correction keeps the earlier value in your history, because every change makes a new twin version.',
      'A photo you start but never confirm is deleted after 24 hours.',
    ],
  },
  {
    title: 'Deleting your account',
    lines: [
      'Me, then Delete my account. Everything above goes at once: records, photos, twin versions, suggestions, comparisons and any dietitian access.',
      'This prototype keeps no backups. A note that an account was deleted stays in the audit log, without your name, email or any record.',
      'A review a dietitian wrote on someone else’s suggestion stays in that person’s record. If you are the dietitian, your name and licence number stay on it.',
    ],
  },
  {
    title: 'A research prototype',
    lines: [
      'HumanTwin is a graduation project of the Arab Academy for Science, Technology and Maritime Transport. It does not diagnose, prescribe or replace a doctor, dietitian or pharmacist.',
    ],
  },
];
