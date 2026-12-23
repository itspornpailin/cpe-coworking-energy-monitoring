import type { Language } from "../i18n/translations";
import type { StudyMood } from "./studyMood";

// What a zone's capybara says. The mood follows brightness only, so the lines do too.
export const BUBBLES: Record<Language, Record<StudyMood, readonly string[]>> = {
  en: {
    ready: [
      "Enough light to read. Let's study!",
      "I can see every word. Ready!",
      "Nice and bright. Books out!",
      "Good light here. Sit with me?",
    ],
    drowsy: [
      "Getting dim... my eyes feel heavy.",
      "I can read, but I have to squint.",
      "A bit more light, please?",
    ],
    sleeping: [
      "Zzz... too dark to see my notes.",
      "Zzz... wake me when the lights are on.",
      "It's so dark... perfect for a nap. Zzz",
    ],
    unknown: [
      "No news from the light sensor yet.",
      "Hmm... I can't tell how bright it is.",
      "Waiting for the sensor to say hello.",
    ],
  },
  th: {
    ready: [
      "แสงพออ่านแล้ว มาอ่านหนังสือกัน!",
      "เห็นชัดทุกตัวอักษร พร้อมแล้ว!",
      "สว่างกำลังดี หยิบหนังสือได้เลย!",
      "แสงตรงนี้ดีนะ มานั่งด้วยกันไหม",
    ],
    drowsy: [
      "เริ่มมืดแล้ว ตาจะปิดอยู่แล้ว...",
      "พออ่านได้ แต่ต้องเพ่งหน่อย",
      "ขอแสงเพิ่มอีกนิดได้ไหม",
    ],
    sleeping: [
      "ครอก... มืดจนมองไม่เห็นโน้ตเลย",
      "ครอก... เปิดไฟแล้วค่อยปลุกนะ",
      "มืดขนาดนี้ งีบสักหน่อยดีกว่า ครอก",
    ],
    unknown: [
      "ยังไม่ได้ข่าวจากเซนเซอร์แสงเลย",
      "อืม... บอกไม่ได้ว่าสว่างแค่ไหน",
      "รอเซนเซอร์ทักมาอยู่นะ",
    ],
  },
};
