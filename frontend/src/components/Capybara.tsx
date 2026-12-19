import drowsy from "../assets/capybara/drowsy.png";
import ready from "../assets/capybara/ready.png";
import sleeping from "../assets/capybara/sleeping.png";
import unknown from "../assets/capybara/unknown.png";
import type { StudyMood } from "../lib/studyMood";

const PICTURES: Record<StudyMood, string> = { drowsy, ready, sleeping, unknown };

// Decorative: the mood is also written next to it.
export function Capybara({ mood }: { mood: StudyMood }) {
  return (
    <img
      className={`capybara is-${mood}`}
      src={PICTURES[mood]}
      alt=""
      width={320}
      height={320}
      draggable={false}
    />
  );
}
