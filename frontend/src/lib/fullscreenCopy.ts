// Words for the full-screen map and its zone squares. The Thai is not yet checked by a native speaker.
export const FULLSCREEN_COPY = {
  en: {
    enter: "Full screen",
    exit: "Exit full screen",
    normal: "Normal",
    tooDark: "Too dark",
    moods: {
      ready: "Ready to study",
      drowsy: "A bit dim",
      sleeping: "Too dark, sleeping",
      unknown: "No recent data",
    },
    legend:
      "The capybara follows brightness only. It is ready at half of the zone's minimum lux or more, a bit dim from one fifth, and asleep below that.",
  },
  th: {
    enter: "เต็มจอ",
    exit: "ออกจากเต็มจอ",
    normal: "ปกติ",
    tooDark: "มืดเกินไป",
    moods: {
      ready: "พร้อมอ่านหนังสือ",
      drowsy: "แสงค่อนข้างน้อย",
      sleeping: "มืดเกินไป หลับอยู่",
      unknown: "ไม่มีข้อมูลล่าสุด",
    },
    legend:
      "คาปิบาราดูจากความสว่างอย่างเดียว พร้อมอ่านเมื่อถึงครึ่งหนึ่งของค่าลักซ์ต่ำสุดของโซนขึ้นไป แสงค่อนข้างน้อยเมื่อถึงหนึ่งในห้า และหลับเมื่อต่ำกว่านั้น",
  },
} as const;
