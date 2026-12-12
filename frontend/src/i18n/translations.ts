export type Language =
  | "en"
  | "th";

export type Theme =
  | "day"
  | "night";

export const translations = {
  en: {
    status: {
      reporting: "Sensors reporting",
      people: "People in the room",
      offline:
        "Cannot reach the server. The values on this page may be missing or out of date.",
    },

    header: {
      brand:
        "CPE Co-Working Space",

      brandSubtitle:
        "Environment Monitoring Dashboard",

      subtitle:
        "Illuminance & Temperature Monitoring",

      guest:
        "Guest",

      admin:
        "Admin",

      login:
        "Login",

      logout:
        "Logout",

      dayMode:
        "Day",

      nightMode:
        "Night",

      languageLabel:
        "Language",

      switchToDay:
        "Switch to day mode",

      switchToNight:
        "Switch to night mode",
    },

    room: {
      title:
        "CPE Co-Working Space",

      subtitle:
        "Simplified room view based on the as-built plan",

      pending:
        "Sensor markers will appear after installation positions are finalized.",

      note:
        "The room drawing is simplified for dashboard use. Sensor positions are not shown yet.",

      scale:
        "Scale",
    },

    auth: {
      title:
        "Administrator Login",

      loginPrompt:
        "Enter your administrator account to access restricted controls.",

      username:
        "Username",

      password:
        "Password",

      login:
        "Login",

      close:
        "Close login",

      working:
        "Please wait...",

      invalidCredentials:
        "Invalid username or password.",

      requestFailed:
        "Unable to complete the authentication request.",
    },

    health: {
      title:
        "System Status",

      subtitle:
        "Backend development diagnostics",

      refresh:
        "Refresh",

      checking:
        "Checking...",

      backend:
        "Backend API",

      database:
        "PostgreSQL",

      connected:
        "Connected",

      unavailable:
        "Unavailable",

      uptime:
        "Uptime",

      timestamp:
        "Server time",

      backendUnavailable:
        "Unable to connect to the backend.",
    },
  },

  th: {
    status: {
      reporting: "เซนเซอร์ที่ส่งข้อมูล",
      people: "คนในห้อง",
      offline:
        "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ค่าบนหน้านี้อาจไม่แสดงหรือไม่เป็นปัจจุบัน",
    },

    header: {
      brand:
        "CPE Co-Working Space",

      brandSubtitle:
        "แดชบอร์ดติดตามสภาพแวดล้อม",

      subtitle:
        "ติดตามค่าความส่องสว่างและอุณหภูมิ",

      guest:
        "ผู้เยี่ยมชม",

      admin:
        "ผู้ดูแลระบบ",

      login:
        "เข้าสู่ระบบ",

      logout:
        "ออกจากระบบ",

      dayMode:
        "กลางวัน",

      nightMode:
        "กลางคืน",

      languageLabel:
        "ภาษา",

      switchToDay:
        "เปลี่ยนเป็นโหมดกลางวัน",

      switchToNight:
        "เปลี่ยนเป็นโหมดกลางคืน",
    },

    room: {
      title:
        "CPE Co-Working Space",

      subtitle:
        "ภาพห้องแบบย่อจากแปลน As-built",

      pending:
        "ตำแหน่งเซนเซอร์จะแสดงหลังจากกำหนดจุดติดตั้งแล้ว",

      note:
        "แปลนห้องถูกลดรายละเอียดเพื่อให้เหมาะกับหน้า Dashboard และยังไม่แสดงตำแหน่งเซนเซอร์",

      scale:
        "สเกล",
    },

    auth: {
      title:
        "เข้าสู่ระบบผู้ดูแลระบบ",

      loginPrompt:
        "กรอกบัญชีผู้ดูแลระบบเพื่อใช้งานส่วนควบคุมที่จำกัดสิทธิ์",

      username:
        "ชื่อผู้ใช้",

      password:
        "รหัสผ่าน",

      login:
        "เข้าสู่ระบบ",

      close:
        "ปิดหน้าต่างเข้าสู่ระบบ",

      working:
        "กรุณารอสักครู่...",

      invalidCredentials:
        "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",

      requestFailed:
        "ไม่สามารถดำเนินการยืนยันตัวตนได้",
    },

    health: {
      title:
        "สถานะระบบ",

      subtitle:
        "ข้อมูลสำหรับตรวจสอบระบบระหว่างการพัฒนา",

      refresh:
        "รีเฟรช",

      checking:
        "กำลังตรวจสอบ...",

      backend:
        "Backend API",

      database:
        "PostgreSQL",

      connected:
        "เชื่อมต่อแล้ว",

      unavailable:
        "ไม่สามารถเชื่อมต่อ",

      uptime:
        "ระยะเวลาทำงาน",

      timestamp:
        "เวลาของเซิร์ฟเวอร์",

      backendUnavailable:
        "ไม่สามารถเชื่อมต่อ Backend ได้",
    },
  },
} as const;