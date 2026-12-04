/**
 * GBS SCHOOL MANAGEMENT SYSTEM — AUTO-UPDATING OPERATING GUIDE & PRESENTATION REGISTRY
 * Single dynamic source of truth for:
 *  1. Every user role's complete tab-by-tab dashboard Operating Guide
 *  2. AI Voice Assistant synchronized live tab-switching walkthrough (`gbs_guide_switch_tab`)
 *  3. Auto-updating Presentation Video scenes & Dashboard Architecture breakdown
 *
 * Whenever a new tab, capability, or release highlight is added here (or registered at runtime),
 * BOTH the Operating Guide and Presentation Videos update automatically across all devices.
 */

export const SYSTEM_GUIDE_VERSION = "2026.12.3";
export const SYSTEM_GUIDE_LAST_UPDATED = "2026-12-03";

export const SYSTEM_RELEASE_HIGHLIGHTS = [
  "Headmaster / Chancellor Institutional Positions Builder — create Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics & custom positions with live delegated operational offices",
  "Automatic CCTV Video Recording on Camera Turn-On with Instant Save Footage or Ignore Footage Decision Prompt & Security Footage Vault",
  "Mobile Phone & Tablet First-Launch Laptop/PC Appearance Notice ('YOU WOULD ENJOY THE APPEARANCE IF YOU LAUNCH ON A LAPTOP OR PC.')",
  "Royal Maroon, Gold & Pure White Left-Sidebar Blueprint across all dashboards (zero screen shake, zero clipped text)",
  "Headmaster Live Ongoing Online Class Supervision Alert — see teacher name & class, join & exit anytime without ending class",
  "Pending Staff Membership Applications 4-Tab Workflow — Pending, Approved, Rejected & Call to Re-interview",
  "Headmaster Staff Clock-In & Workplace Photo Proof Verification Desk",
  "Official Digital ID Card Generator (Student, Staff, Guardian, Alumni — strictly excluded for Developer)",
  "Deleted Staff & Student Strict Access Lockout until Re-Registration & Headmaster Approval",
  "Accountant School-Wide Preferred Country Currency Selector + Developer 38-Currency Live FX Exchange & Converter",
  "54 Countries & 32 World Languages synced directly to AI Voice Assistant + Camera Capture Visual Language Translator",
  "School Clinic External Hospital Transfers & Referrals Registry for students, teachers, and lecturers",
  "AI Voice Operating Guide Live Tour that switches dashboard tabs live as it narrates each section"
];

export const ROLE_TAB_GUIDES = {
  ADMIN: {
    roleKey: "ADMIN",
    shortLabel: "Headmaster",
    badge: "EXECUTIVE COMMAND • HEADMASTER / PRINCIPAL",
    title: "Headmaster / Principal Command Center — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Every single tab on the Headmaster Dashboard explained clearly: Staff Applications, Live Class Join/Exit, Clock-In Verification, Emergency Guardian Locator, CCTV, Admissions, Bus Transport & Finance.",
    dashboardRoute: "/portal/admin/dashboard",
    poster: "/assets/real/headmaster_desk.jpg",
    videoSrc: "/videos/video1_headmaster_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "staff",
        tabLabel: "Pending Staff Applications & Staff Directory",
        category: "Governance",
        purpose:
          "Manage all teaching and non-teaching staff applications across four clean status tabs: Pending, Approved, Rejected, and Call to Re-interview — plus manage active or removed staff accounts.",
        exactActions: [
          "Switch between Pending, Approved, Rejected, and Call to Re-interview tabs to review each applicant's credentials, qualification, and department.",
          "Click Approve to activate a staff member's dashboard access immediately and send an official approval notification.",
          "Click Call to Re-interview to schedule an interview date, time, venue, and notes — login stays blocked with clear re-interview instructions until approved.",
          "Click Reject to decline an unqualified application, or Delete to immediately lock out a removed staff/student until they re-register and receive Headmaster approval."
        ],
        voiceNarration:
          "Welcome to the Pending Staff Applications and Directory tab. Here the Headmaster reviews every staff application across four tabs: Pending, Approved, Rejected, and Call to Re-interview. You can approve qualified staff, schedule a re-interview with date and venue, reject applications, or remove accounts so deleted staff or students cannot log in unless they re-register and receive your approval.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "staffAttendance",
        tabLabel: "Staff Clock-In & Workplace Proof Desk",
        category: "Governance",
        purpose:
          "Verify daily staff workplace arrival clock-ins, inspect submitted workplace photo proofs and GPS timestamps, and approve or query staff attendance records.",
        exactActions: [
          "Review incoming daily staff clock-in records showing staff name, role, arrival timestamp, GPS verification, and workplace proof photo.",
          "Click Verify & Approve Clock-In to confirm authentic presence on campus, or flag late/unverified submissions for HR review.",
          "Export verified attendance logs for monthly HR and Accountant payroll synchronization."
        ],
        voiceNarration:
          "Now we are on the Staff Clock-In and Workplace Proof Desk. Inspect every staff member's daily arrival timestamp and workplace proof photo, then click Verify and Approve to confirm on-site presence for HR and payroll records.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "locator",
        tabLabel: "Emergency Guardian Locator (Live GPS)",
        category: "Safety",
        purpose:
          "Instantly locate any student's parent or emergency guardian during a medical, safety, or disciplinary incident with verified phone numbers and live Google Maps GPS directions.",
        exactActions: [
          "Search by Student Name, Student ID, or Parent Phone Number to retrieve verified emergency contact details immediately.",
          "Click Launch Live GPS Directions to open exact residence/workplace route coordinates on Google Maps.",
          "Place an urgent direct voice call, video call, or emergency SMS dispatch directly to the verified guardian."
        ],
        voiceNarration:
          "This is the Emergency Guardian Locator tab. During any student emergency, enter the student name or parent phone number to pull up verified guardian contacts, launch live Google Maps GPS directions to their home or workplace, and call or message them immediately.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "positions",
        tabLabel: "Institutional Positions & Delegated Offices",
        category: "Governance",
        purpose:
          "Create custom institutional positions (Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics, Examinations Officer & more), configure real operational powers, appoint staff or provision new officers, and endorse their official reports.",
        exactActions: [
          "Click Create New Position or pick a one-click institutional preset (Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics).",
          "Select the exact operational capabilities (Exam Vetting, Classes & Curriculum, Admissions, Circulars, Attendance Audit, CCTV, Finance Oversight) the position will execute.",
          "Appoint an existing approved staff member or create a new officeholder account so they can immediately serve the institution from their dedicated Position Office."
        ],
        voiceNarration:
          "On the Institutional Positions tab, the Headmaster or Chancellor can create any position such as Assistant Headmaster, Vice Chancellor, Head of Department, or Head of Academics, grant them real working powers, appoint staff, and endorse their departmental reports.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "cctv",
        tabLabel: "Live Campus CCTV, Auto-Recording & Footage Vault",
        category: "Safety",
        purpose:
          "Monitor live campus camera feeds, automatically record video the moment any CCTV camera is turned ON, choose whether to Save or Ignore footage when turned OFF, and pair feeds to the Headmaster mobile phone.",
        exactActions: [
          "Turn ON any campus CCTV channel or live optical hardware camera — automatic video recording begins immediately with a live timer.",
          "When you turn the camera OFF, preview the recorded clip and choose Save Footage (stored permanently in the Security Footage Vault) or Ignore Footage (discarded cleanly).",
          "Use Mobile Link pairing to securely connect the Headmaster's authorized smartphone for remote supervision."
        ],
        voiceNarration:
          "On the Live Campus CCTV and Auto-Recording tab, turning any CCTV camera on immediately begins automatic video recording. When you turn the camera off, the system prompts you to preview and either save the footage to the Security Vault or ignore and discard it.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "admissions",
        tabLabel: "Admissions Intake & Student Enrollment",
        category: "Governance",
        purpose:
          "Review prospective student applications, inspect academic history and medical biodata, and approve admission to issue Student IDs and acceptance letters.",
        exactActions: [
          "Inspect pending student admissions, previous school records, and guardian details.",
          "Click Approve Admission to enroll the student, auto-assign their class and Student ID, and sync medical data to the School Clinic.",
          "Print or send official school-branded admission letters."
        ],
        voiceNarration:
          "The Admissions Intake tab lets you review new student applications, verify parent and medical biodata, approve enrollment with one click, and issue official school-branded admission letters.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "academics",
        tabLabel: "Academics, Live Classes & Term Schedule",
        category: "Academics",
        purpose:
          "Supervise active academic classes, receive instant alerts whenever a Teacher starts an ongoing online class, and join or exit live classrooms without ending the class.",
        exactActions: [
          "Whenever any Teacher starts an online class, a Royal Maroon & Gold Live Class Supervision alert appears showing the Teacher's name and class details.",
          "Click Join Live Class (video or audio-only) to observe any ongoing online class in real time.",
          "Click Exit Online Class (Keep Class Running) whenever you are ready to leave — the teacher and students continue undisturbed.",
          "Publish the official term academic schedule, classes, and subject allocations."
        ],
        voiceNarration:
          "On the Academics and Live Classes tab, you supervise all active classes and timetables. Whenever any teacher starts an online class, you receive an instant alert showing the teacher's name and class, and you can join live and exit anytime without ending the teacher's class.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "examVetting",
        tabLabel: "Examination Vetting & Approval Desk",
        category: "Academics",
        purpose:
          "Review teacher-submitted examinations before release to students, verify marking rubrics, and approve or request revisions.",
        exactActions: [
          "Inspect submitted MCQ, Theory, True/False, and Case Study exam drafts with full questions and marking schemes.",
          "Click Approve & Release to Students or Return for Revision with exact Headmaster comments."
        ],
        voiceNarration:
          "The Examination Vetting Desk allows the Headmaster to inspect every teacher-created exam paper before students see it, then approve it for publication or return it with revision notes.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "lessonVetting",
        tabLabel: "Teacher Lesson Notes Vetting",
        category: "Academics",
        purpose:
          "Inspect weekly NaCCA / GES / Cambridge lesson plans uploaded by teachers and sign off on curriculum quality.",
        exactActions: [
          "Read submitted weekly lesson notes by subject, class, and teacher.",
          "Click Approve & Sign Off or send improvement feedback directly to the teacher."
        ],
        voiceNarration:
          "In the Teacher Lesson Notes Vetting tab, review weekly lesson plans submitted by faculty and click Approve and Sign Off to verify curriculum compliance.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "attendanceCrossCheck",
        tabLabel: "Weekly Attendance Cross-Check Desk",
        category: "Academics",
        purpose:
          "Audit teacher-submitted daily and weekly student attendance registers across every class.",
        exactActions: [
          "Verify daily present, late, and absent counts submitted by class teachers.",
          "Approve completed weekly registers so teachers can archive them permanently."
        ],
        voiceNarration:
          "The Weekly Attendance Cross-Check Desk lets you inspect class roll-calls submitted by teachers and approve completed weekly registers for permanent archiving.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "subscriptionRenewal",
        tabLabel: "Subscription Renewal & Official MoMo Verification",
        category: "Finance",
        purpose:
          "Renew your school platform subscription on time via Official MoMo (0554594193 — GABRIEL KUBI OSEI-APPIAH) using your exact school name as reference, place a verification call to confirm payment reached destination, or pay instantly online.",
        exactActions: [
          "Review live subscription status, active period dates, and remaining days before expiry.",
          "Send renewal payment to Official MoMo 0554594193 (Registered Name: GABRIEL KUBI OSEI-APPIAH) with your exact School Name as payment reference.",
          "Click Call 0554594193 Now to Verify Payment (or start a Live In-System Call to Developer) to confirm payment reached destination.",
          "Submit your MoMo Transaction Reference or click Pay Online & Renew Instantly, and track your cross-device renewal history."
        ],
        voiceNarration:
          "On the Subscription Renewal tab, the Headmaster or Chancellor can renew the school subscription on time by sending Mobile Money to 0554594193 under GABRIEL KUBI OSEI-APPIAH with the exact school name as payment reference, placing a direct call to verify payment reached destination, and submitting the transaction reference to Developer Control.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "feeApprovals",
        tabLabel: "Fee Structure Approvals & School Currency Audit",
        category: "Finance",
        purpose:
          "Review and approve Accountant fee structures, procurement requests, and live financial totals displayed in the school's selected country currency.",
        exactActions: [
          "Inspect tuition, boarding, bus, and laboratory fee schedules proposed by the Accountant in the school's active currency.",
          "Approve fee structures and procurement budgets so billing and receipts update across all Parent and Student portals."
        ],
        voiceNarration:
          "On the Fee Approvals and Currency Audit tab, review fee structures and procurement budgets submitted by the Accountant in your school's chosen country currency, and approve them for live billing.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "defaulters",
        tabLabel: "Fee Defaulters & Clearance Oversight",
        category: "Finance",
        purpose:
          "Monitor overdue tuition accounts, review follow-up actions by Secretary and Accountant, and manage clearance exemptions.",
        exactActions: [
          "Inspect students with unpaid term balances in the school's active currency.",
          "Coordinate guardian reminders or approve temporary exam clearance where appropriate."
        ],
        voiceNarration:
          "The Fee Defaulters Oversight tab displays students with outstanding balances so you can track arrears follow-ups and manage official fee clearance.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "busTransport",
        tabLabel: "School Bus Transport & Route Management",
        category: "Operations",
        purpose:
          "Manage school bus routes, termly transport fares, assigned drivers, and student boarding rosters.",
        exactActions: [
          "Create or update bus routes, pickup stops, driver phone numbers, and term transport fees.",
          "Assign boarding students to specific buses so Parents see live bus GPS updates."
        ],
        voiceNarration:
          "On the School Bus Transport tab, create bus routes, assign drivers and fares, and manage student bus boarding lists synced live with the Parent portal.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "roster",
        tabLabel: "School Directory & Role Headcount Roster",
        category: "Governance",
        purpose:
          "View the complete institutional roster of Teachers, Students, Parents, Accountants, HR, Clinic, Secretary, Staff, and Alumni.",
        exactActions: [
          "Filter users by role or department, inspect profile details, and preview or print Official Digital ID Cards.",
          "Suspend or permanently delete former staff or students — deleted accounts are immediately locked out until re-registration and Headmaster approval."
        ],
        voiceNarration:
          "The School Directory Roster displays live counts and member lists across every role, lets you inspect Official Digital ID Cards, and lets you lock or remove former accounts safely.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "hr_audits",
        tabLabel: "HR & Payroll Executive Audits",
        category: "Governance",
        purpose:
          "Review HR personnel audits, leave approvals, salary structures, and staffing compliance reports.",
        exactActions: [
          "Inspect staff leave history, punctuality summaries, and salary tier proposals submitted by HR.",
          "Sign off on executive staffing audits before Accountant payroll disbursement."
        ],
        voiceNarration:
          "In HR and Payroll Executive Audits, inspect staff leave logs, punctuality reports, and salary tier summaries prepared by HR.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "School Clinic & Hospital Transfer Oversight",
        category: "Safety",
        purpose:
          "Review summary campus health alerts and external hospital transfer/referral notices filed by the School Doctor or Nurse (while clinical notes remain doctor/nurse controlled).",
        exactActions: [
          "Monitor emergency hospital transfer notifications involving students, teachers, or lecturers.",
          "Coordinate parent emergency calls using the Emergency Guardian Locator when a referral occurs."
        ],
        voiceNarration:
          "The School Clinic Oversight tab keeps the Headmaster informed of urgent campus medical alerts and external hospital transfers logged by the School Doctor and Nurse.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "communications",
        tabLabel: "Campus Communications, Live Calls & Circulars",
        category: "Communication",
        purpose:
          "Initiate 1-to-1 or group video/voice calls, broadcast official circulars, translate messages into 32 languages, and respond to parent/staff inquiries.",
        exactActions: [
          "Launch live two-way video or voice calls with Teachers, Parents, HR, Accountant, or the Developer.",
          "Publish official school circulars and respond to parent or developer directives cleanly."
        ],
        voiceNarration:
          "Finally, the Communications and Circulars tab lets you publish official school announcements, reply to inquiries, and start crystal-clear two-way video or voice calls across all campus portals.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      }
    ]
  },

  TEACHER: {
    roleKey: "TEACHER",
    shortLabel: "Teacher",
    badge: "ACADEMIC FACULTY • TEACHER / LECTURER",
    title: "Teacher & Lecturer Academic Suite — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Live Online Classes (notifying Headmaster), Multi-Format Exams, AI OMR Scanner, Tick-by-Tick Attendance, Lesson Notes, Grading & Official Digital Staff ID.",
    dashboardRoute: "/portal/teacher/dashboard",
    poster: "/assets/real/teacher_scanner.jpg",
    videoSrc: "/videos/video2_teacher_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "classes",
        tabLabel: "My Classes & Live Online Classroom",
        category: "Academics",
        purpose:
          "View assigned classes, start live online video lessons (automatically notifying the Headmaster so they can observe anytime), and manage classroom rosters.",
        exactActions: [
          "Click Start Live Online Class to launch an interactive two-way video/voice class with enrolled students.",
          "The Headmaster is notified automatically with your name and class title and can join or exit without interrupting your session.",
          "Check assigned subjects, class periods, and enrolled student rosters."
        ],
        voiceNarration:
          "Welcome to My Classes and Live Online Classroom. Here you view your assigned classes and launch live interactive online lessons. Starting a live class automatically alerts the Headmaster, who can join to supervise and exit anytime without ending your class.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "attendance",
        tabLabel: "Daily & Weekly Student Attendance Register",
        category: "Academics",
        purpose:
          "Mark individual student roll-call as Present, Absent, or Late and submit weekly registers to the Headmaster Checkup Desk.",
        exactActions: [
          "Tick each student Present, Late, or Absent in seconds — absence triggers instant guardian awareness.",
          "Submit completed weekly attendance registers to the Headmaster for sign-off and permanent archiving."
        ],
        voiceNarration:
          "On the Attendance Register tab, mark each student individually as Present, Late, or Absent, then submit weekly registers to the Headmaster for official approval and archiving.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "exams",
        tabLabel: "Multi-Format Question Bank & Exam Timetable Guide",
        category: "Examinations",
        purpose:
          "Create timed online examinations across all 6 formats (MCQ, Theory/Essay, True/False, Short Answer, Fill-in-Blank, Case Study) and manage the Official Examination Timetable Guide.",
        exactActions: [
          "Select any question format tab or mix formats inside one exam, add marking rubrics, and set exact date/time windows.",
          "Add or sync Examination Timetable Guide slots so students know every exam date, hall, and permitted tools.",
          "Open submitted student theory scripts to grade typed essays and publish final scores."
        ],
        voiceNarration:
          "This is the Multi-Format Question Bank and Examination Timetable tab. Build Multiple Choice, Theory Essay, True or False, Short Answer, Fill-in-Blank, and Case Study exams, schedule examination timetable slots, and grade typed student scripts.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "examVetting",
        tabLabel: "Exam Vetting Submission Status",
        category: "Examinations",
        purpose:
          "Track Headmaster vetting approval status for every draft examination paper before student release.",
        exactActions: [
          "Submit newly drafted exams to the Headmaster Vetting Desk and read revision feedback if returned.",
          "Monitor approved papers ready for timed student sitting."
        ],
        voiceNarration:
          "On the Exam Vetting tab, track whether your exam drafts are awaiting Headmaster vetting, approved for student release, or returned for edits.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "scanner",
        tabLabel: "AI OMR Optical Exam Sheet Scanner",
        category: "Examinations",
        purpose:
          "Scan physical paper bubble answer sheets via camera or image upload for rapid automatic grading.",
        exactActions: [
          "Configure your A/B/C/D Master Answer Key for the test.",
          "Capture or upload student OMR sheets and review auto-graded results before pushing to the gradebook."
        ],
        voiceNarration:
          "The AI OMR Exam Scanner lets you scan paper multiple-choice sheets with your camera, compare them against your master answer key, and post verified grades straight into the gradebook.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "assignments",
        tabLabel: "Homework & Continuous Assessment",
        category: "Academics",
        purpose:
          "Post class assignments with deadlines, collect student uploads, and record continuous assessment marks.",
        exactActions: [
          "Create new homework tasks with instructions, due dates, and maximum marks.",
          "Review submitted files and award scores synced directly to Student and Parent portals."
        ],
        voiceNarration:
          "On the Assignments tab, publish homework with clear deadlines, review student submissions, and record continuous assessment grades.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "lessonPlans",
        tabLabel: "Lesson Plans & NaCCA / GES Curriculum",
        category: "Academics",
        purpose:
          "Author weekly lesson plans aligned to national/international curricula and submit them to the Headmaster for sign-off.",
        exactActions: [
          "Draft lesson objectives, strands, teaching aids, and assessments.",
          "Submit weekly plans to the Headmaster Lesson Vetting Desk and download official curriculum guides."
        ],
        voiceNarration:
          "The Lesson Plans and Curriculum tab lets you write weekly lesson notes, align with curriculum standards, and submit them to the Headmaster for sign-off.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "topicVideos",
        tabLabel: "Topic Videos & Recorded Explanations",
        category: "Academics",
        purpose:
          "Upload or record short topic explanation videos and audio voice notes so absent or revising students can replay lessons anytime.",
        exactActions: [
          "Upload lesson recordings organized by subject and topic.",
          "Share voice explanations directly to class streams."
        ],
        voiceNarration:
          "In Topic Videos, upload lesson recordings and audio notes so students who missed class or are revising for exams can replay your teaching anytime.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "meetings",
        tabLabel: "Live Video Calls & Faculty Meetings",
        category: "Communication",
        purpose:
          "Conduct live two-way video/voice meetings with the Headmaster, parents, or colleagues with incoming voice call alerts.",
        exactActions: [
          "Start a video or voice call with any school member or accept incoming calls announced by the AI Voice Assistant.",
          "Toggle camera, microphone, and screen sharing seamlessly."
        ],
        voiceNarration:
          "On the Meetings and Calls tab, host live two-way video or voice calls with parents, faculty, or the Headmaster, complete with instant voice alerts on incoming calls.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "transcripts",
        tabLabel: "Terminal Reports & Class Gradebook",
        category: "Academics",
        purpose:
          "Compute final termly scores, add teacher remarks, and prepare official school-branded report cards.",
        exactActions: [
          "Verify class test (30%) and exam (70%) totals per student.",
          "Enter personalized conduct and academic remarks and submit for Headmaster publication."
        ],
        voiceNarration:
          "The Terminal Reports and Gradebook tab compiles continuous assessment and examination marks so you can add teacher remarks and publish verified terminal report cards.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "My Health & Clinic Status (Read-Only)",
        category: "Welfare",
        purpose:
          "View your personal campus clinic visits and any hospital referral notice issued by the School Doctor or Nurse.",
        exactActions: [
          "Check your own clinic attendance and referral slips safely without exposing other staff records."
        ],
        voiceNarration:
          "Finally, the Clinic tab shows your personal health visits and any official hospital transfer slip recorded by the School Clinic.",
        previewPhoto: "/assets/real/teacher_scanner.jpg"
      }
    ]
  },

  ACCOUNTANT: {
    roleKey: "ACCOUNTANT",
    shortLabel: "Accountant",
    badge: "TREASURY & FINANCE • ACCOUNTANT / BURSAR",
    title: "Accountant & Bursar Treasury — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "School-Wide Preferred Country Currency Selector, Term Invoices, Multi-Gateway Reconciliation, Debtors, Payroll, Alumni Endowment & GAAP Reports.",
    dashboardRoute: "/portal/accountant/dashboard",
    poster: "/assets/real/accountant_finance.jpg",
    videoSrc: "/videos/video5_accountant_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "invoices",
        tabLabel: "Term Fee Invoices & School Currency Settings",
        category: "Finance",
        purpose:
          "Choose the school's official preferred country currency (synced automatically across the entire school & Headmaster audits) and issue itemized term fee invoices.",
        exactActions: [
          "Select your school's official Preferred Country Currency (e.g. GHS, USD, NGN, KES, GBP, EUR, INR, ZAR, etc.) — every fee, receipt, payroll, and Headmaster audit reflects this currency automatically.",
          "Click Generate Term Fee Invoice to bill classes or individual students across tuition, boarding, bus, and ICT items.",
          "Download or send itemized invoices directly to Parent and Student portals."
        ],
        voiceNarration:
          "Welcome to Term Fee Invoices and School Currency Settings. Select your institution's preferred country currency so every portal and Headmaster audit displays amounts accurately, then generate and dispatch itemized term fee invoices.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "payments",
        tabLabel: "Receipts & Live Payment Collections",
        category: "Finance",
        purpose:
          "Record cash, cheque, bank transfer, and Mobile Money payments, issue numbered receipts, and track real-time daily revenue.",
        exactActions: [
          "Post manual walk-in cash or bank deposit receipts against any student invoice.",
          "Print official school-branded cryptographic receipts and verify real-time balance deductions."
        ],
        voiceNarration:
          "On the Receipts and Payments tab, log walk-in cash, bank slip, and mobile money payments, issue official numbered receipts, and monitor real-time fee collection totals.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "gateways",
        tabLabel: "Multi-Gateway Reconciliation (Paystack / Hubtel / MoMo)",
        category: "Finance",
        purpose:
          "Verify online Parent and Student Mobile Money / Card transactions server-to-server, sync pending webhooks, and handle refunds cleanly.",
        exactActions: [
          "Enter a transaction reference to verify payment authenticity directly with Paystack, Hubtel, or Bank gateways.",
          "Click Sync Pending Transactions to reconcile delayed mobile money callbacks automatically."
        ],
        voiceNarration:
          "The Payment Gateways tab verifies MTN MoMo, Telecel Cash, Visa, Mastercard, and Bank payments server-to-server and syncs pending transactions with one click.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "debtors",
        tabLabel: "Fee Debtors & Overdue Arrears Desk",
        category: "Finance",
        purpose:
          "Track students with overdue fee balances and dispatch SMS or portal payment reminders to guardians.",
        exactActions: [
          "Filter debtors by class, term, or overdue threshold in the school's active currency.",
          "Click Send Arrears Reminder to notify guardians and coordinate with the Secretary follow-up desk."
        ],
        voiceNarration:
          "In the Debtors and Arrears Desk, filter unpaid student balances by class and send polite overdue reminders to parents via SMS or portal messages.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "fee-structures",
        tabLabel: "Class Fee Structures & Headmaster Approval",
        category: "Finance",
        purpose:
          "Define termly fee templates per grade level and submit them to the Headmaster for official sign-off.",
        exactActions: [
          "Build fee items for Nursery, Primary, JHS, SHS, or Tertiary cohorts.",
          "Submit structures to the Headmaster Fee Approvals tab before mass invoicing."
        ],
        voiceNarration:
          "On the Fee Structures tab, configure termly fee schedules for each grade level and submit them to the Headmaster for formal executive approval.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "statements",
        tabLabel: "GAAP / IFRS Financial Statements & Audits",
        category: "Reporting",
        purpose:
          "Generate live Daily, Weekly, Monthly, and Termly financial reports including Trial Balance, Income Statement, and Balance Sheet.",
        exactActions: [
          "Switch reporting periods cleanly between Daily, Weekly, Monthly, and Termly views.",
          "Export audit-ready financial statements synchronized with the Headmaster audit console."
        ],
        voiceNarration:
          "The Financial Statements and Audits tab compiles real-time Daily, Weekly, Monthly, and Termly Trial Balances, Income Statements, and Balance Sheets ready for Headmaster or external audit.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "expenses",
        tabLabel: "Campus Expenses, Payroll & Procurement",
        category: "Finance",
        purpose:
          "Manage school operating expenses, process HR-synced staff payroll, and pay Headmaster-approved procurement vouchers.",
        exactActions: [
          "Review staff salary tiers synced from HR and disburse monthly payslips.",
          "Track utility, maintenance, and stationery expenditures against school budgets."
        ],
        voiceNarration:
          "On Expenses, Payroll, and Procurement, disburse monthly salaries synced from HR salary tiers and log approved school operational expenses.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "alumni-gifts",
        tabLabel: "Alumni Endowment & Donations Ledger",
        category: "Finance",
        purpose:
          "Track verified donations and scholarship pledges sent from the Alumni Portal and issue tax/endowment receipts.",
        exactActions: [
          "Inspect incoming alumni pledges and mark verified disbursements into campus development accounts."
        ],
        voiceNarration:
          "Finally, the Alumni Endowment Ledger reconciles every alumni scholarship gift and development pledge directly into the school treasury.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      }
    ]
  },

  HR: {
    roleKey: "HR",
    shortLabel: "HR Officer",
    badge: "PERSONNEL & WORKFORCE • HUMAN RESOURCES",
    title: "Human Resources (HR) Portal — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Cleanly organized Staff Directory, Biometric & Workplace Attendance Audits, Leave Approvals, Salary Grouping, Video Calls & Official Staff ID.",
    dashboardRoute: "/portal/hr/dashboard",
    poster: "/assets/real/hr_director_office.jpg",
    videoSrc: "/videos/video6_staff_hr_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "staff_roster",
        tabLabel: "Staff Directory & Recruitment Onboarding",
        category: "Personnel",
        purpose:
          "View, search, onboard, and organize all teaching and non-teaching personnel with contracts, qualifications, departments, and Official Digital Staff IDs.",
        exactActions: [
          "Filter staff by role, department, or contract status with zero clipped labels on desktop or mobile.",
          "Onboard new staff profiles for Headmaster approval and inspect staff digital ID badges."
        ],
        voiceNarration:
          "Welcome to the HR Staff Directory and Recruitment tab. Here you manage every teaching and non-teaching staff profile, verify contracts and departments, and inspect Official Staff IDs.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      },
      {
        tabId: "hr_audits",
        tabLabel: "Staff Clock-In & Biometric Attendance Audits",
        category: "Compliance",
        purpose:
          "Audit daily workplace clock-in proofs, punctuality trends, and absenteeism across all campus departments.",
        exactActions: [
          "Inspect staff arrival/departure logs and Headmaster-verified workplace photo clock-ins.",
          "Flag chronic lateness or export monthly attendance compliance summaries."
        ],
        voiceNarration:
          "On the Attendance Audits tab, review daily staff clock-in times, Headmaster-verified workplace photo proofs, and monthly punctuality metrics.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      },
      {
        tabId: "leaves",
        tabLabel: "Staff Leave Request Approvals",
        category: "Personnel",
        purpose:
          "Adjudicate Annual, Medical, Maternity, Paternity, and Study leave requests with automatic substitute alerts.",
        exactActions: [
          "Review leave dates, reasons, and remaining leave days for each applicant.",
          "Click Approve Leave or Decline Leave with official HR remarks."
        ],
        voiceNarration:
          "The Leave Request Approvals tab lets HR review pending Annual, Sick, Maternity, and Study leave applications and approve or decline them cleanly.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      },
      {
        tabId: "payroll_structure",
        tabLabel: "Salary Tiers & Payroll Structure Grouping",
        category: "Compensation",
        purpose:
          "Configure base salary grades, allowances, SSNIT/tax deductions, and sync approved salary tiers directly to the Accountant payroll module.",
        exactActions: [
          "Create or adjust salary grade levels in the school's official preferred currency.",
          "Push approved salary structures to the Accountant for monthly disbursement."
        ],
        voiceNarration:
          "In Salary Tiers and Payroll Grouping, define base salaries, allowances, and statutory deductions synced directly with the Accountant Payroll desk.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "calls",
        tabLabel: "Live Staff Interviews & Video Calls",
        category: "Communication",
        purpose:
          "Conduct live video or voice interviews with staff candidates and communicate directly with the Headmaster and department heads.",
        exactActions: [
          "Start a 1-to-1 video interview or answer incoming calls announced by the AI Voice Assistant."
        ],
        voiceNarration:
          "On the Video Calls tab, conduct live candidate interviews and two-way calls with the Headmaster and staff members.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "My Health & Clinic Status",
        category: "Welfare",
        purpose:
          "View your personal campus clinic status and any medical referral records safely.",
        exactActions: [
          "Inspect your own clinic visits and official referral slips."
        ],
        voiceNarration:
          "Finally, the Clinic tab shows your own personal clinic records while preserving strict medical privacy for all other staff.",
        previewPhoto: "/assets/real/hr_director_office.jpg"
      }
    ]
  },

  CLINIC: {
    roleKey: "CLINIC",
    shortLabel: "School Clinic",
    badge: "MEDICAL & INFIRMARY • SCHOOL DOCTOR & NURSE",
    title: "School Clinic (Doctor & Nurse) — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Clinical Consultations, Sickbay Admissions, External Hospital Transfers & Referrals Registry, Pharmacy Stock & Emergency Parent Alerts.",
    dashboardRoute: "/portal/clinic/dashboard",
    poster: "/assets/real/school_clinic_medical.jpg",
    videoSrc: "/videos/video6_staff_hr_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "treat",
        tabLabel: "Clinical Consultation & Patient Triage",
        category: "Clinical",
        purpose:
          "Record vitals, symptoms, diagnosis, treatment notes, and sickbay rest orders for students, teachers, lecturers, and staff.",
        exactActions: [
          "Select any enrolled student, teacher, or staff member from the live school directory.",
          "Log temperature, blood pressure, diagnosis, prescribed medication, and whether guardian notification is needed."
        ],
        voiceNarration:
          "Welcome to Clinical Consultation and Triage. Select any student, teacher, or staff member, log vital signs, diagnosis, and treatment notes, and admit to sickbay if observation is required.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      },
      {
        tabId: "referrals",
        tabLabel: "Hospital Transfers & External Referrals Registry",
        category: "Clinical",
        purpose:
          "Track every student, teacher, or lecturer transferred from the school clinic to an external hospital for specialized medical reference.",
        exactActions: [
          "Click Log Hospital Transfer / Referral to record patient name, role (Student / Teacher / Lecturer / Staff), destination hospital name, ward/unit, hospital phone, clinical reason, ambulance/escort officer, and parent notification status.",
          "Update referral status live (Transferred -> Admitted at Hospital -> Stabilized -> Discharged & Returned to Campus).",
          "Print an Official Hospital Referral Slip for the receiving emergency room doctor."
        ],
        voiceNarration:
          "This is the Hospital Transfers and External Referrals Registry. Whenever a student, teacher, or lecturer requires external hospital care, record the receiving hospital, reason for transfer, escort officer, and track status all the way through discharge and safe return to campus.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      },
      {
        tabId: "visits",
        tabLabel: "Sickbay Visit Logs & Medical History",
        category: "Clinical",
        purpose:
          "Review chronological clinic visits, follow-up appointments, and chronic allergy or asthma alerts.",
        exactActions: [
          "Search past visits by student/staff name, date, or condition.",
          "Verify blood group and emergency medical notes synced from admissions."
        ],
        voiceNarration:
          "On the Sickbay Visit Logs tab, inspect full treatment history, blood group records, allergies, and scheduled follow-ups for every campus member.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      },
      {
        tabId: "pharmacy",
        tabLabel: "Infirmary Pharmacy & Medicine Stock",
        category: "Pharmacy",
        purpose:
          "Track infirmary drug quantities, expiry dates, dispensing logs, and low-stock reorder alerts.",
        exactActions: [
          "Log incoming medicine batches with expiry dates and deduct dispensed doses automatically.",
          "Request replenishment stock before essential first-aid or prescription items run low."
        ],
        voiceNarration:
          "In the Infirmary Pharmacy tab, monitor medicine quantities, track batch expiry dates, and raise low-stock alerts before supplies run out.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      },
      {
        tabId: "directory",
        tabLabel: "Campus Medical Profiles & Allergies Directory",
        category: "Clinical",
        purpose:
          "Inspect verified blood groups, allergies, chronic conditions, and guardian emergency numbers synced at registration.",
        exactActions: [
          "Look up any student or staff medical profile instantaneously before administering medication."
        ],
        voiceNarration:
          "The Medical Profiles Directory gives doctors and nurses instant lookup of blood groups, allergies, and guardian emergency phone numbers.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      },
      {
        tabId: "calls",
        tabLabel: "Emergency Guardian & Headmaster Calls",
        category: "Communication",
        purpose:
          "Place immediate two-way voice or video calls to parents, hospital desks, or the Headmaster during clinical emergencies.",
        exactActions: [
          "Call the Headmaster or student's guardian directly from the clinic desk."
        ],
        voiceNarration:
          "On the Emergency Calls tab, connect immediately by voice or video with the Headmaster or a student's parent during any urgent medical incident.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  STUDENT: {
    roleKey: "STUDENT",
    shortLabel: "Student",
    badge: "SCHOLAR PORTAL • STUDENT",
    title: "Student Scholar Portal — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Official Student ID Card, Online Multi-Format Exams, Timetable, Live Classes, Homework, E-Library, Fee History & Report Cards.",
    dashboardRoute: "/portal/student/dashboard",
    poster: "/assets/real/student_elearning.jpg",
    videoSrc: "/videos/video3_student_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "courses",
        tabLabel: "My Subjects & Learning Overview",
        category: "Academics",
        purpose:
          "View all enrolled subjects, assigned teachers, attendance summary, and your Official Digital Student ID Card.",
        exactActions: [
          "Click My ID Card in the top bar anytime to view, update passport photo, or print your Official Student ID Card.",
          "Inspect enrolled subjects, syllabus progress, and recent teacher notices."
        ],
        voiceNarration:
          "Welcome to My Subjects and Learning Overview. View all your enrolled courses, open your Official Student ID Card from the top bar, and track your weekly academic progress.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "timetable",
        tabLabel: "Class & Official Examination Timetable",
        category: "Academics",
        purpose:
          "Check daily class schedules and the Official Examination Timetable & Revision Procedure Guide published by teachers.",
        exactActions: [
          "Verify subject periods, classroom venues, and upcoming exam dates, halls, and permitted exam tools."
        ],
        voiceNarration:
          "On the Timetable tab, check your daily lesson periods as well as the Official Examination Timetable Guide with exam dates, start times, halls, and revision scope.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "exams",
        tabLabel: "Online CBT & Multi-Format Examination Center",
        category: "Examinations",
        purpose:
          "Sit timed online exams supporting Multiple Choice, True/False, Fill-in-Blank, Short Answer, Theory Essay, and Case Study questions.",
        exactActions: [
          "Click Begin Active Examination Now during the scheduled window.",
          "Jump between question formats using the section strip, type essay answers with auto-save, and click Submit Final Examination."
        ],
        voiceNarration:
          "This is the Online Examination Center. Click Begin Active Examination when your exam opens, answer Multiple Choice, True or False, Fill-in-Blank, and Theory questions cleanly, and submit for instant grading.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "assignments",
        tabLabel: "Homework & Assignment Submissions",
        category: "Academics",
        purpose:
          "View pending teacher homework, upload completed solutions before the deadline, and review graded feedback.",
        exactActions: [
          "Upload documents or type assignment answers and track teacher marks."
        ],
        voiceNarration:
          "On the Assignments tab, read homework prompts from your teachers, upload completed work before the deadline, and inspect graded comments.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "meetings",
        tabLabel: "Live Virtual Classes & Study Video Calls",
        category: "Communication",
        purpose:
          "Join teacher-hosted live online classes and interactive two-way study calls with clear audio and video.",
        exactActions: [
          "Click Join Live Class when your teacher broadcasts a lesson, or join cooperative study sessions."
        ],
        voiceNarration:
          "In Live Virtual Classes, join your teacher's live interactive video lessons with two-way camera and microphone support.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "topicVideos",
        tabLabel: "Recorded Topic Videos & Voice Notes",
        category: "Academics",
        purpose:
          "Replay teacher topic explanation videos and audio notes anytime for revision or catching up after absence.",
        exactActions: [
          "Filter recorded lectures by subject and watch step-by-step explanations on phone or laptop."
        ],
        voiceNarration:
          "On Recorded Topic Videos, replay lesson videos and teacher voice explanations anytime to revise for exams.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "library",
        tabLabel: "Digital E-Library & Language Translator",
        category: "Resources",
        purpose:
          "Read school e-books and open the 32-language text & camera translator to understand foreign terms immediately.",
        exactActions: [
          "Open STEM and humanities e-books and use the Camera or Text Translator whenever you encounter unfamiliar words."
        ],
        voiceNarration:
          "The Digital E-Library gives you 24-7 access to textbooks and connects seamlessly to the multi-language text and camera translator.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "report-card",
        tabLabel: "Official Terminal Report Cards",
        category: "Academics",
        purpose:
          "View and print school-branded Terminal Report Cards stamped with verified grades, GPA/positions, and Headmaster remarks.",
        exactActions: [
          "Select any academic term and click Print / Download Official Report Card."
        ],
        voiceNarration:
          "On Official Terminal Report Cards, inspect your published term grades, teacher remarks, and print stamped report cards.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "attendance",
        tabLabel: "My Attendance Record",
        category: "Academics",
        purpose:
          "Track your daily classroom roll-call presence, late arrivals, and termly attendance percentage.",
        exactActions: [
          "Review verified attendance logs recorded by your class and subject teachers each day."
        ],
        voiceNarration:
          "On My Attendance Record, track your daily roll-call presence and verify your overall term attendance rate.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "peer-chat",
        tabLabel: "Peer Chat & Study Circle",
        category: "Collaboration",
        purpose:
          "Exchange study notes, images, and revision questions safely with classmates inside your school.",
        exactActions: [
          "Select a classmate from the study circle directory to share messages and revision attachments."
        ],
        voiceNarration:
          "In Peer Chat and Study Circle, collaborate with classmates, exchange revision notes, and solve homework questions together.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "cooperative-conferencing",
        tabLabel: "Cooperative Video Study",
        category: "Collaboration",
        purpose:
          "Host or join interactive peer voice and video study rooms for group assignments and exam preparation.",
        exactActions: [
          "Click Launch Study Room in Audio or Video mode to collaborate live with study partners."
        ],
        voiceNarration:
          "On Cooperative Video Study, start or join live group voice and video study rooms with fellow scholars.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "alumni",
        tabLabel: "Alumni Hall of Fame",
        category: "Collaboration",
        purpose:
          "Explore distinguished school graduates, career pathways, and alumni mentorship highlights.",
        exactActions: [
          "Browse verified alumni profiles and inspiration stories from past graduating cohorts."
        ],
        voiceNarration:
          "The Alumni Hall of Fame showcases inspiring graduates and career mentorship highlights from your school's alumni network.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "fees-history",
        tabLabel: "Fee Invoices, Receipts & Self-Payment",
        category: "Finance",
        purpose:
          "Inspect school fee invoices in your school's active currency, settle fees online, and download official receipts.",
        exactActions: [
          "Check paid vs remaining balances and download verified receipts."
        ],
        voiceNarration:
          "In Fee Invoices and Receipts, check your tuition balances in your school's official currency and download verified payment receipts.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "stationery",
        tabLabel: "School Stationery Store",
        category: "Campus Services",
        purpose:
          "View approved textbooks, uniforms, exercise books, and stationery items priced by the school bursar.",
        exactActions: [
          "Browse available textbooks and school supplies in your school's official currency."
        ],
        voiceNarration:
          "On the School Stationery Store tab, check official textbooks, uniforms, and approved school supplies.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "My Health & Sickbay Records",
        category: "Welfare",
        purpose:
          "View your own campus clinic visits and any hospital referral notice safely in read-only mode.",
        exactActions: [
          "Verify your blood group, allergy profile, and sickbay visits."
        ],
        voiceNarration:
          "Finally, the Clinic tab lets you review your personal health visits and emergency medical profile safely.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  PARENT: {
    roleKey: "PARENT",
    shortLabel: "Parent",
    badge: "FAMILY HUB • PARENT / GUARDIAN",
    title: "Parent & Guardian Mobile Hub — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Multi-Child Switcher, Attendance Alerts, Tuition Payments in School Currency, Live Bus GPS, Report Cards, Live Calls & Guardian ID.",
    dashboardRoute: "/portal/parent/dashboard",
    poster: "/assets/real/parent_mobile.jpg",
    videoSrc: "/videos/video4_parent_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "children",
        tabLabel: "My Children / Ward Overview",
        category: "Family",
        purpose:
          "Switch seamlessly between all enrolled children to monitor academic progress, conduct, and daily campus status.",
        exactActions: [
          "Select any child at the top of the panel to refresh attendance, grades, bus route, and fee balance instantly.",
          "Open My ID Card from the top bar for verified Parent/Guardian pickup identification."
        ],
        voiceNarration:
          "Welcome to My Children Overview. Switch between your enrolled children to view their attendance, exam results, bus transport status, and school fee balance in one place.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "attendance",
        tabLabel: "Daily Gate & Classroom Attendance",
        category: "Monitoring",
        purpose:
          "Track daily classroom roll-call and campus turnstile check-in/check-out timestamps for each ward.",
        exactActions: [
          "Review present, late, and absent dates and receive real-time absence notifications."
        ],
        voiceNarration:
          "On the Attendance tab, check daily arrival timestamps and classroom roll-call history for your child.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "fees",
        tabLabel: "School Fee Invoices & Instant Online Payment",
        category: "Finance",
        purpose:
          "View itemized school fee bills in the school's active currency, pay instantly via Mobile Money or Card, and download verified receipts.",
        exactActions: [
          "Click Pay School Fees via MoMo / Card to settle tuition, boarding, or bus fees securely.",
          "Download official receipts reconciled live with the Accountant ledger."
        ],
        voiceNarration:
          "In School Fees and Payments, inspect itemized bills in the school's official currency, pay via Mobile Money or bank card, and download verified receipts instantly.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "grades",
        tabLabel: "Academic Results & Terminal Report Cards",
        category: "Academics",
        purpose:
          "Review published exam scores, subject progress, teacher comments, and printable Terminal Report Cards.",
        exactActions: [
          "Compare term-by-term subject scores and print verified report cards."
        ],
        voiceNarration:
          "The Academic Results tab shows your child's exam scores, continuous assessment, and official printable terminal report cards.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "locator",
        tabLabel: "Live School Bus GPS & Pickup Safety",
        category: "Safety",
        purpose:
          "Monitor your child's assigned school bus route, driver contact number, and boarding/alighting updates.",
        exactActions: [
          "Track bus route status and update emergency home/workplace pickup coordinates."
        ],
        voiceNarration:
          "On Live School Bus GPS and Safety, check your child's assigned bus route, driver phone number, and real-time transit status.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "admissions",
        tabLabel: "New Student Admissions & Enquiries",
        category: "Admissions",
        purpose:
          "Apply for new ward admissions, track Headmaster review decisions, and download official admission letters.",
        exactActions: [
          "Submit prospective sibling admissions or enquiries and download approved admission letters."
        ],
        voiceNarration:
          "In Admissions and Enquiries, submit new admission applications, track Headmaster review notices, and download official admission letters.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "communications",
        tabLabel: "Teacher Voice Notes & Direct Chat",
        category: "Communication",
        purpose:
          "Exchange direct messages and listen to teacher voice notes regarding your child's progress.",
        exactActions: [
          "Send written or voice inquiries directly to assigned teachers or school leadership."
        ],
        voiceNarration:
          "On Teacher Direct Chat, exchange messages and voice notes directly with your child's teachers and school leadership.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "meetings",
        tabLabel: "Parent-Teacher Meetings & Live Calls",
        category: "Communication",
        purpose:
          "Join scheduled parent-teacher conferences and 1-to-1 two-way video or voice calls with clear audio and video.",
        exactActions: [
          "Join active PTA/parent-teacher meetings or start direct voice and video calls with faculty."
        ],
        voiceNarration:
          "On Parent-Teacher Meetings and Live Calls, join scheduled conferences and hold live two-way video or voice calls with teachers.",
        previewPhoto: "/assets/real/parent_mobile.jpg"
      },
      {
        tabId: "stationery",
        tabLabel: "School Stationery & Approved Prices",
        category: "Campus Services",
        purpose:
          "Inspect official school textbooks, uniforms, and stationery supplies priced in the school's active currency.",
        exactActions: [
          "Review approved school stationery and uniform lists published by the bursar."
        ],
        voiceNarration:
          "In School Stationery and Prices, inspect approved textbooks, uniforms, and campus supplies in your school's currency.",
        previewPhoto: "/assets/real/student_elearning.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "Ward Health & Hospital Referral Alerts",
        category: "Safety",
        purpose:
          "Receive immediate transparency on your child's school clinic visits and any external hospital transfer slip.",
        exactActions: [
          "Review sickbay visit summaries and emergency hospital transfer details immediately."
        ],
        voiceNarration:
          "Finally, the Clinic tab keeps you informed about any sickbay visit or external hospital referral concerning your child.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  SECRETARY: {
    roleKey: "SECRETARY",
    shortLabel: "Secretary",
    badge: "FRONT DESK & RECORDS • SCHOOL SECRETARY",
    title: "School Secretary Front Office — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Visitor Logbook, Official Letters & Circulars, Headmaster Appointments, Fee Defaulter Checkups, Live Calls & Staff ID.",
    dashboardRoute: "/portal/secretary/dashboard",
    poster: "/assets/real/secretary_office_desk.jpg",
    videoSrc: "/videos/video6_staff_hr_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "visitors",
        tabLabel: "Campus Visitor Sign-In & Pass Desk",
        category: "Front Office",
        purpose:
          "Register incoming parents, inspectors, and official campus visitors with arrival/departure times and host officer.",
        exactActions: [
          "Log visitor full name, phone, purpose, host department, and sign-out time cleanly."
        ],
        voiceNarration:
          "Welcome to the Campus Visitor Desk. Log every arriving guest, assign their host office, and record sign-out times cleanly.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "letters",
        tabLabel: "Official School Letters & Circular Drafting",
        category: "Correspondence",
        purpose:
          "Draft, stamp, archive, and dispatch official institutional letters, parent circulars, and attestations.",
        exactActions: [
          "Compose school-branded official letters and maintain an indexed correspondence register."
        ],
        voiceNarration:
          "On Official Letters and Circulars, draft stamped school correspondence, parent circulars, and attestations synced with the Headmaster.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "appointments",
        tabLabel: "Headmaster & Office Appointment Schedule",
        category: "Front Office",
        purpose:
          "Book, confirm, reschedule, and track parent and stakeholder appointments for the Headmaster's office.",
        exactActions: [
          "Create calendar appointment slots and mark guests checked in upon arrival."
        ],
        voiceNarration:
          "In Appointments, schedule and coordinate parent and visitor meetings for the Headmaster and administrative offices.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "defaultersFollowup",
        tabLabel: "Fee & Attendance Defaulters Call Checkups",
        category: "Headmaster Directives",
        purpose:
          "Follow up on Headmaster directives by phoning guardians or students to verify reasons for missed exams, absenteeism, or unpaid fees and submitting checkup feedback.",
        exactActions: [
          "Dial parent or student mobile contacts, log call outcomes, and click Submit Verified Checkup Feedback to Headmaster."
        ],
        voiceNarration:
          "On Defaulters Call Checkups, contact listed parents or students on Headmaster directives and submit verified follow-up reports directly back to the Headmaster.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "stationery",
        tabLabel: "School Stationery Price List & Supplies",
        category: "Campus Services",
        purpose:
          "Reference approved school textbooks, uniforms, and stationery prices in the school's official currency when answering parent and front-desk inquiries.",
        exactActions: [
          "Browse current Headmaster-approved stationery items, unit prices, and stock availability."
        ],
        voiceNarration:
          "In the Stationery Price List tab, quickly answer front-desk questions about official textbooks, uniforms, and approved prices in your school's currency.",
        previewPhoto: "/assets/real/secretary_office_desk.jpg"
      },
      {
        tabId: "calls",
        tabLabel: "Office Intercom, Live Calls & Direct SMS",
        category: "Communication",
        purpose:
          "Connect instantly by video, voice, direct SMS, or voice notes with the Headmaster, Accountant, HR, Teachers, or Parents.",
        exactActions: [
          "Launch calls or receive incoming calls with live AI Voice Assistant caller announcements."
        ],
        voiceNarration:
          "The Video, Voice Calls and SMS tab connects the front desk immediately by voice, video, or SMS to every campus department.",
        previewPhoto: "/assets/real/headmaster_desk.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "My Personal Health & Clinic Record",
        category: "Welfare",
        purpose:
          "View your own confidential staff clinic visits and any hospital referral notice in strict read-only mode.",
        exactActions: [
          "Inspect your personal sickbay checkup history safely."
        ],
        voiceNarration:
          "Finally, My Health Status provides confidential read-only access to your personal campus clinic visits.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  STAFF: {
    roleKey: "STAFF",
    shortLabel: "Staff",
    badge: "CAMPUS OPERATIONS • NON-TEACHING STAFF",
    title: "Non-Teaching & Operations Staff Portal — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Workplace Clock-In Photo Proof, Daily Duties, Gate QR Security, Inventory Stores, Facility Maintenance & Official Staff ID.",
    dashboardRoute: "/portal/staff/dashboard",
    poster: "/assets/real/staff_gate_turnstile.jpg",
    videoSrc: "/videos/video6_staff_hr_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "duties",
        tabLabel: "Workplace Clock-In Proof & Daily Shift Duties",
        category: "Operations",
        purpose:
          "Submit daily workplace arrival clock-in with photo proof for Headmaster verification and track assigned operational duties.",
        exactActions: [
          "Click Clock In With Workplace Photo Proof upon arriving on campus — immediately queued on the Headmaster Verification Desk.",
          "Mark assigned daily shift checklists completed."
        ],
        voiceNarration:
          "Welcome to Workplace Clock-In and Daily Duties. Submit your daily arrival clock-in with workplace photo proof for Headmaster verification and check off your assigned campus shift tasks.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "inventory",
        tabLabel: "Stores, Stock Ledger & Requisitions",
        category: "Inventory",
        purpose:
          "Track textbooks, cleaning items, laboratory materials, uniforms, and departmental stock requisitions.",
        exactActions: [
          "Add stock items, review low-stock thresholds, and fulfill approved departmental requisitions."
        ],
        voiceNarration:
          "On the Stores and Inventory tab, monitor campus stock levels, alert low-stock items, and issue approved requisitions.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      },
      {
        tabId: "maintenance",
        tabLabel: "Facility Maintenance & Repair Tickets",
        category: "Operations",
        purpose:
          "Report and resolve campus electrical, plumbing, classroom furniture, and generator maintenance tickets.",
        exactActions: [
          "Log new maintenance tickets with urgency level and update ticket completion status."
        ],
        voiceNarration:
          "In Facility Maintenance, log campus repair work orders and update statuses as repairs are completed.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "incidents",
        tabLabel: "Campus Gate Security & Incident Log",
        category: "Safety",
        purpose:
          "Log campus gate turnstile checks, security observations, and escalate urgent safety incidents directly to the Headmaster.",
        exactActions: [
          "Verify student/staff digital ID cards at campus gates and escalate urgent incidents immediately."
        ],
        voiceNarration:
          "On Gate Security and Incidents, verify digital ID cards at campus entrances and escalate any safety alert directly to the Headmaster.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "stationery",
        tabLabel: "Stationery Store & Supply Expenses",
        category: "Campus Services",
        purpose:
          "Track school stationery stock, uniforms, and approved campus store items synced with the school's currency.",
        exactActions: [
          "Review approved school stationery inventory and supply pricing."
        ],
        voiceNarration:
          "On the Stationery Store tab, inspect school supplies, uniforms, and campus store items synced to your institution's currency.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "admissions",
        tabLabel: "Admissions Document Verification",
        category: "Front Office Support",
        purpose:
          "Support campus intake by verifying applicant birth certificates, prior transcripts, and forwarding verified dossiers to the Headmaster.",
        exactActions: [
          "Open applicant dossiers, confirm physical documents, and click Verify Documents."
        ],
        voiceNarration:
          "In Admissions Document Verification, confirm submitted student intake records and forward verified files to the Headmaster.",
        previewPhoto: "/assets/real/secretary_office_desk.jpg"
      },
      {
        tabId: "calls",
        tabLabel: "Campus Calls & Team Coordination",
        category: "Communication",
        purpose:
          "Place and receive live two-way voice and video calls with the Headmaster, HR, Secretary, and colleagues.",
        exactActions: [
          "Answer incoming calls announced by AI Voice Alert or initiate direct calls."
        ],
        voiceNarration:
          "The Calls tab keeps operations staff connected by live voice and video with campus leadership.",
        previewPhoto: "/assets/real/staff_gate_turnstile.jpg"
      },
      {
        tabId: "clinic",
        tabLabel: "My Health Status & Clinic Desk",
        category: "Welfare",
        purpose:
          "Review your confidential staff health visits and any hospital referral notices safely in read-only mode.",
        exactActions: [
          "Inspect personal campus sickbay records and medical alerts."
        ],
        voiceNarration:
          "Finally, the School Clinic tab gives you confidential read-only access to your personal health visits and emergency alerts.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  ALUMNI: {
    roleKey: "ALUMNI",
    shortLabel: "Alumni",
    badge: "CONVOCATION NETWORK • ALUMNI",
    title: "Alumni & Convocation Portal — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Cumulative Academic Records, Official Transcripts, Clearance Forms, Endowment Pledges, Reunions & Official Alumni ID.",
    dashboardRoute: "/portal/alumni/dashboard",
    poster: "/assets/real/alumni_convocation.jpg",
    videoSrc: "/videos/gbs_complete_system_roles_master_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "CUMULATIVE_RECORDS",
        tabLabel: "Cumulative Academic History",
        category: "Credentials",
        purpose:
          "Review verified historical grades, graduation honors, and cryptographic credential validation codes.",
        exactActions: [
          "Inspect term-by-term academic history and open your Official Digital Alumni ID Card from the top bar."
        ],
        voiceNarration:
          "Welcome to Cumulative Academic History. Inspect your verified graduation record and open your Official Digital Alumni ID Card anytime.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "OFFICIAL_TRANSCRIPT",
        tabLabel: "Official Transcript & Verification Requests",
        category: "Credentials",
        purpose:
          "Order stamped official academic transcripts and generate employer/university verification codes.",
        exactActions: [
          "Request official PDF or sealed transcripts and track processing progress."
        ],
        voiceNarration:
          "On Official Transcripts, request stamped academic transcripts and share instant cryptographic verification codes with universities or employers.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "CLEARANCE_FORMS",
        tabLabel: "Graduation Clearance & Departmental Sign-Off",
        category: "Credentials",
        purpose:
          "View and print your Official Graduation & Departure Clearance Certificate signed by Library, Labs, Bursar, and Principal.",
        exactActions: [
          "Verify departmental clearance sign-offs and print your sealed PDF clearance certificate."
        ],
        voiceNarration:
          "In Graduation Clearance, inspect departmental sign-offs across Library, Labs, and the Bursar and print your official departure clearance certificate.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "BATCHES",
        tabLabel: "Completion Batches & Cohort Archives",
        category: "Community",
        purpose:
          "Browse graduating cohorts, class awards, and convocation records across academic years.",
        exactActions: [
          "Select a graduating year to view cohort statistics and distinguished honors graduates."
        ],
        voiceNarration:
          "On Completion Batches, explore graduating cohorts and archival honors across school years.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "ZOOM_REUNIONS",
        tabLabel: "Convocation Reunions & Mentorship Sessions",
        category: "Community",
        purpose:
          "Schedule or join 1-click virtual cohort reunions and career mentorship sessions.",
        exactActions: [
          "Schedule a reunion or join an upcoming mentorship video room directly from the portal."
        ],
        voiceNarration:
          "In Convocation Reunions and Mentorship, schedule or join live virtual class reunions and career mentorship sessions.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "DIRECTORY",
        tabLabel: "Global Alumni Directory & Verification",
        category: "Community",
        purpose:
          "Search fellow verified graduates by cohort, profession, or chapter to expand professional networking.",
        exactActions: [
          "Search verified alumni records and connect with classmates worldwide."
        ],
        voiceNarration:
          "On the Global Alumni Directory, reconnect with verified graduates across professions and regional chapters.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "ENDOWMENT",
        tabLabel: "Alma Mater Endowment & Scholarship Pledges",
        category: "Giving",
        purpose:
          "Contribute toward campus projects and student scholarships in the school's preferred currency (synced directly to the Accountant ledger).",
        exactActions: [
          "Select an active campus development fund, pledge or pay securely, and download your endowment receipt."
        ],
        voiceNarration:
          "In Alma Mater Endowment, support campus projects and student scholarships with payments synced directly to the school Accountant ledger.",
        previewPhoto: "/assets/real/alumni_convocation.jpg"
      },
      {
        tabId: "MY_HEALTH",
        tabLabel: "My Historical Health & Clinic Record",
        category: "Welfare",
        purpose:
          "Review your confidential campus clinic records in strict read-only mode.",
        exactActions: [
          "Inspect your personal health record archive safely."
        ],
        voiceNarration:
          "Finally, My Health Status gives you confidential read-only access to your historical school health records.",
        previewPhoto: "/assets/real/school_clinic_medical.jpg"
      }
    ]
  },

  INVENTORY: {
    roleKey: "INVENTORY",
    shortLabel: "Inventory",
    badge: "STORES & PROCUREMENT • INVENTORY",
    title: "Inventory, Stores & Procurement — Complete Tab-by-Tab Operating Guide",
    subtitle:
      "Stock Ledger, Low-Stock Reorder Alerts, Departmental Requisitions & Supplier Purchase Orders.",
    dashboardRoute: "/portal/staff/dashboard",
    poster: "/assets/real/accountant_finance.jpg",
    videoSrc: "/videos/video6_staff_hr_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "inventory",
        tabLabel: "Stock Ledger & Low-Stock Quarantine",
        category: "Inventory",
        purpose:
          "Track real-time quantities of textbooks, science equipment, ICT assets, uniforms, and stationery with automatic low-stock flags.",
        exactActions: [
          "Register new stock items, track batch expiry dates, and approve departmental stock requisitions."
        ],
        voiceNarration:
          "On the Inventory Stock Ledger, log campus supplies, monitor low-stock reorder thresholds, and fulfill departmental requisitions cleanly.",
        previewPhoto: "/assets/real/accountant_finance.jpg"
      }
    ]
  },

  DEVELOPER: {
    roleKey: "DEVELOPER",
    shortLabel: "Developer",
    badge: "PLATFORM ENGINEERING • DEVELOPER CONTROL CENTER",
    title: "Developer Control Center — Complete Tab-by-Tab Operating Guide (LIVE_PRODUCTION)",
    subtitle:
      "School Onboarding, 38-Currency Global FX Converter & Rate Desk, Payment Gateways, Subscriptions & Auto-Lock, Intrusion Sentinel, Central Engine & Backups.",
    dashboardRoute: "/developer-control-center",
    poster: "/assets/real/developer_engineer.jpg",
    videoSrc: "/videos/video7_developer_role_guide.mp4",
    accent: "#4A0404",
    goldAccent: "#D4AF37",
    tabs: [
      {
        tabId: "onboarding",
        tabLabel: "School Signups & Institution Approvals",
        category: "Tenants",
        purpose:
          "Review newly registered schools, verify Headmaster identity photos, and approve, suspend, lock, or permanently remove tenants.",
        exactActions: [
          "Inspect pending institution signups and click Approve Institution to activate all role portals with exact school branding.",
          "Lock delinquent tenants or restore access immediately after payment confirmation."
        ],
        voiceNarration:
          "Welcome to the Developer School Signups and Approvals tab. Inspect newly onboarded schools, verify Headmaster credentials, and approve, lock, or restore institutional tenants in live production.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "currency_exchange",
        tabLabel: "Global Currency Exchange Rate & Converter (38 Currencies)",
        category: "Finance Engine",
        purpose:
          "View live market exchange rates across 38 world currencies (such as USD to GHS Cedis, GBP to NGN, EUR to KES), convert amounts instantaneously, refresh market rates, and verify official platform rates.",
        exactActions: [
          "Use the Instant Currency Converter and 1-click quick pairs (USD to GHS, EUR to GHS, GBP to GHS, USD to NGN, USD to INR) to check exact current values anytime.",
          "Click Refresh Live FX Market Rates to pull current global exchange rates with full timestamp visibility.",
          "Use Developer Official Rate Verification to lock or adjust an authoritative rate with a full audit log."
        ],
        voiceNarration:
          "This is the Global Currency Exchange Rate and Converter dashboard. Monitor live exchange rates across 38 currencies including U.S. Dollars to Ghana Cedis, convert amounts instantaneously, refresh live market rates, and record verified official rates.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "payment_admin",
        tabLabel: "Payment Gateways & Webhook Monitor",
        category: "Finance Engine",
        purpose:
          "Manage institutional Paystack/Hubtel subaccounts, TEST vs LIVE mode switches, webhook delivery retries, and subscription settlements.",
        exactActions: [
          "Audit payment gateway status across schools and retry failed webhook callbacks cleanly."
        ],
        voiceNarration:
          "On Payment Gateways and Webhook Monitor, manage school payment subaccounts, verify gateway health, and retry failed payment webhooks.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "licenses",
        tabLabel: "Subscriptions, Billing & Auto-Lock Engine",
        category: "Tenants",
        purpose:
          "Monitor per-student subscription cycles, 14-day notices, 7-day grace periods, and run automated delinquent tenant locking.",
        exactActions: [
          "Verify MoMo subscription renewals and unlock or extend institutional license windows."
        ],
        voiceNarration:
          "In Subscriptions and Auto-Lock Engine, oversee institutional license renewals, grace countdowns, and automated lock controls.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "intrusion_sentinel",
        tabLabel: "Intrusion Sentinel & Security Alerts",
        category: "Security",
        purpose:
          "Inspect unauthorized access attempts, brute-force alerts, suspicious IP activity, and enforce real-time security lockouts.",
        exactActions: [
          "Review live threat events, blocked IPs, and cross-tenant isolation integrity."
        ],
        voiceNarration:
          "The Intrusion Sentinel tab monitors authentication anomalies, brute-force attempts, and real-time platform security alerts.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "rcce",
        tabLabel: "Central Engine (RCCE) & System Telemetry",
        category: "Infrastructure",
        purpose:
          "Monitor live Render server uptime, database connectivity, memory/CPU health, and real-time API throughput.",
        exactActions: [
          "Inspect backend runtime telemetry, PostgreSQL health, and Socket.IO realtime channels."
        ],
        voiceNarration:
          "On Central Engine and Telemetry, check live server uptime, PostgreSQL database health, memory load, and active realtime sockets.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "backups",
        tabLabel: "Encrypted Database Backups & Recovery",
        category: "Infrastructure",
        purpose:
          "Generate on-demand database snapshots, inspect backup timestamps, and verify disaster recovery readiness.",
        exactActions: [
          "Trigger verified production backups and check snapshot integrity hashes."
        ],
        voiceNarration:
          "In Database Backups, trigger verified production snapshots and confirm disaster recovery readiness.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "headmaster_calls",
        tabLabel: "Direct Headmaster Support Calls & Directives",
        category: "Communication",
        purpose:
          "Place live two-way video/voice support calls to any school Headmaster and issue official platform directives.",
        exactActions: [
          "Call any registered Headmaster directly or broadcast critical platform notices."
        ],
        voiceNarration:
          "On Direct Headmaster Calls, connect live by video or voice with any registered school Headmaster for priority support.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "headmaster_verifications",
        tabLabel: "Headmaster Picture Verification & Handovers",
        category: "Tenants",
        purpose:
          "Verify Headmaster identity photographs and authorize formal leadership transitions across registered schools.",
        exactActions: [
          "Inspect submitted Headmaster portraits and approve verified leadership handovers."
        ],
        voiceNarration:
          "In Headmaster Picture Verification, validate school principal portraits and sign off on formal leadership transitions.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "locations",
        tabLabel: "School Locations & Global Footprint Map",
        category: "Tenants",
        purpose:
          "View registered institutional campuses on a global coordinate map with real-time operational status.",
        exactActions: [
          "Inspect school GPS coordinates and jump directly to tenant details."
        ],
        voiceNarration:
          "On School Locations, view all registered institutions on the live geographic footprint map.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "biometrics",
        tabLabel: "Root Security & Biometric Access Policy",
        category: "Security",
        purpose:
          "Configure root Developer security PIN policies, facial anti-spoofing safeguards, and console lock controls.",
        exactActions: [
          "Audit biometric verification status and enforce strict root console security."
        ],
        voiceNarration:
          "In Security and Face Access, govern Developer console lock controls and biometric anti-spoofing safeguards.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "headmaster_messages",
        tabLabel: "Headmaster Directives & Executive Inbox",
        category: "Communication",
        purpose:
          "Read official inquiries from school Headmasters and dispatch platform-wide technical directives.",
        exactActions: [
          "Reply to Headmaster messages and broadcast critical maintenance advisories."
        ],
        voiceNarration:
          "On Headmaster Directives and Replies, manage executive messages and dispatch official platform notices.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "telemetry",
        tabLabel: "Server Health, Pool Metrics & Subscriptions",
        category: "Infrastructure",
        purpose:
          "Track live PostgreSQL connection pool health, CPU load, memory footprint, and tenant subscription telemetry.",
        exactActions: [
          "Inspect live database connection pools and verify healthy Render runtime metrics."
        ],
        voiceNarration:
          "On Server Health and Subscriptions, monitor PostgreSQL connection pools, runtime memory, and active tenant subscriptions.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "alerts",
        tabLabel: "System Alerts & Incident Resolution",
        category: "Infrastructure",
        purpose:
          "Track active infrastructure alerts, API anomalies, and mark resolved incidents cleanly.",
        exactActions: [
          "Filter unresolved system alerts and log resolution notes."
        ],
        voiceNarration:
          "In System Alerts, inspect real-time infrastructure notifications and resolve operational incidents.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "deployments",
        tabLabel: "App Releases & Render Deployment History",
        category: "Infrastructure",
        purpose:
          "Review versioned production releases, commit hashes, and Render live deployment status.",
        exactActions: [
          "Verify active release tags and inspect production deployment timestamps."
        ],
        voiceNarration:
          "On App Releases and Deployments, audit versioned builds and live Render production rollouts.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "audit-logs",
        tabLabel: "Immutable Activity History & Audit Logs",
        category: "Security",
        purpose:
          "Review timestamped audit records of every tenant approval, lock/unlock action, FX rate verification, and backup.",
        exactActions: [
          "Search immutable platform audit trails by action type or timestamp."
        ],
        voiceNarration:
          "In Activity History and Audit Logs, inspect immutable logs covering every administrative and platform action.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "multidb",
        tabLabel: "Multi-DB Sharding & Disaster Recovery",
        category: "Infrastructure",
        purpose:
          "Monitor database replication health, sharding readiness, and failover continuity plans.",
        exactActions: [
          "Check primary PostgreSQL sync status and launch the dedicated Multi-DB & DR console."
        ],
        voiceNarration:
          "On Multi-DB and Disaster Recovery, review database replication and failover continuity readiness.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      },
      {
        tabId: "digitaltwin",
        tabLabel: "Campus Digital Twin & IoT Sensors",
        category: "Infrastructure",
        purpose:
          "Inspect 3D digital twin campus mappings and connected security/environmental telemetry sensors.",
        exactActions: [
          "Open the full interactive 3D campus twin canvas and inspect active sensor streams."
        ],
        voiceNarration:
          "Finally, Campus Map and Sensors connects you to the 3D digital twin and campus telemetry overview.",
        previewPhoto: "/assets/real/developer_engineer.jpg"
      }
    ]
  }
};

// Runtime dynamic extensions list so newly added tabs/updates auto-sync immediately
const DYNAMIC_GUIDE_EXTENSIONS = {};

export function normalizeGuideRoleKey(roleInput) {
  const clean = String(roleInput || "ADMIN").toUpperCase().trim();
  if (ROLE_TAB_GUIDES[clean]) return clean;
  if (clean.includes("DEVELOPER") || clean.includes("FOUNDER")) return "DEVELOPER";
  if (clean.includes("HEADMASTER") || clean.includes("PRINCIPAL") || clean.includes("SUPER_ADMIN") || clean.includes("ADMIN")) return "ADMIN";
  if (clean.includes("CLINIC") || clean.includes("DOCTOR") || clean.includes("NURSE")) return "CLINIC";
  if (clean.includes("TEACH") || clean.includes("LECTUR") || clean.includes("FACULTY")) return "TEACHER";
  if (clean.includes("STUD") || clean.includes("PUPIL") || clean.includes("SCHOLAR")) return "STUDENT";
  if (clean.includes("PAREN") || clean.includes("GUARD")) return "PARENT";
  if (clean.includes("ACCOUNT") || clean.includes("BURSAR") || clean.includes("FINANC")) return "ACCOUNTANT";
  if (clean.includes("SECRETARY") || clean.includes("RECEPT")) return "SECRETARY";
  if (clean.includes("HR") || clean.includes("HUMAN")) return "HR";
  if (clean.includes("ALUMN") || clean.includes("GRAD")) return "ALUMNI";
  if (clean.includes("INVENT") || clean.includes("STORE")) return "INVENTORY";
  if (clean.includes("STAFF")) return "STAFF";
  return "ADMIN";
}

export function registerDynamicGuideUpdate(roleKey, newTabEntry) {
  const rk = normalizeGuideRoleKey(roleKey);
  if (!newTabEntry || !newTabEntry.tabId) return;
  if (!DYNAMIC_GUIDE_EXTENSIONS[rk]) DYNAMIC_GUIDE_EXTENSIONS[rk] = [];
  const existsIdx = DYNAMIC_GUIDE_EXTENSIONS[rk].findIndex((t) => t.tabId === newTabEntry.tabId);
  if (existsIdx >= 0) {
    DYNAMIC_GUIDE_EXTENSIONS[rk][existsIdx] = { ...DYNAMIC_GUIDE_EXTENSIONS[rk][existsIdx], ...newTabEntry };
  } else {
    DYNAMIC_GUIDE_EXTENSIONS[rk].push(newTabEntry);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gbs_system_guide_updated", { detail: { roleKey: rk, tabId: newTabEntry.tabId } }));
  }
}

export function getRoleGuideDefinition(roleInput) {
  const rk = normalizeGuideRoleKey(roleInput);
  const base = ROLE_TAB_GUIDES[rk] || ROLE_TAB_GUIDES.ADMIN;
  const extras = DYNAMIC_GUIDE_EXTENSIONS[rk] || [];
  const mergedTabs = [...base.tabs];
  for (const ext of extras) {
    const idx = mergedTabs.findIndex((t) => t.tabId === ext.tabId);
    if (idx >= 0) mergedTabs[idx] = { ...mergedTabs[idx], ...ext };
    else mergedTabs.push(ext);
  }
  return {
    ...base,
    tabs: mergedTabs,
    tabCount: mergedTabs.length,
    version: SYSTEM_GUIDE_VERSION,
    lastUpdated: SYSTEM_GUIDE_LAST_UPDATED,
    releaseHighlights: SYSTEM_RELEASE_HIGHLIGHTS
  };
}

export const GUIDE_ROLE_ORDER = [
  { key: "ADMIN", label: "Headmaster" },
  { key: "TEACHER", label: "Teacher" },
  { key: "ACCOUNTANT", label: "Accountant" },
  { key: "HR", label: "HR Officer" },
  { key: "CLINIC", label: "School Clinic" },
  { key: "STUDENT", label: "Student" },
  { key: "PARENT", label: "Parent" },
  { key: "SECRETARY", label: "Secretary" },
  { key: "STAFF", label: "Campus Staff" },
  { key: "ALUMNI", label: "Alumni" },
  { key: "INVENTORY", label: "Inventory" },
  { key: "DEVELOPER", label: "Developer" }
];

/**
 * Dynamically generates the Presentation Video playlist directly from ROLE_TAB_GUIDES
 * so Presentation Videos auto-update automatically whenever any tab or feature changes.
 */
export function buildDynamicRoleVideos() {
  const allRoleKeys = GUIDE_ROLE_ORDER.map((r) => r.key);
  const roleVideos = allRoleKeys.map((rk, idx) => {
    const def = getRoleGuideDefinition(rk);
    return {
      id: rk,
      roleKey: rk,
      badge: `ROLE ${idx + 1} • ${def.shortLabel.toUpperCase()} (AUTO-SYNCED v${SYSTEM_GUIDE_VERSION})`,
      title: def.title,
      subtitle: def.subtitle,
      videoSrc: def.videoSrc,
      poster: def.poster,
      accent: "#D4AF37",
      primaryMaroon: "#4A0404",
      route: def.dashboardRoute,
      durationLabel: `${def.tabs.length} Live Tabs Covered • v${SYSTEM_GUIDE_VERSION}`,
      exactCommands: def.tabs.map((t) => `${t.tabLabel}: ${t.purpose}`),
      scenes: def.tabs.map((t, sIdx) => ({
        tabId: t.tabId,
        step: `TAB ${sIdx + 1} OF ${def.tabs.length} • ${t.tabLabel.toUpperCase()}`,
        command: (t.exactActions && t.exactActions[0]) || t.purpose,
        action: t.voiceNarration || t.purpose,
        image: t.previewPhoto || def.poster
      })),
      highlights: [
        `Auto-synced to ${def.tabs.length} active dashboard tabs (Guide v${SYSTEM_GUIDE_VERSION})`,
        ...def.tabs.slice(0, 3).map((t) => `${t.tabLabel} — ${t.purpose}`)
      ]
    };
  });

  const masterScenes = [
    {
      step: "SCENE 1 • ROYAL MAROON & GOLD BLUEPRINT + HEADMASTER COMMAND",
      command: "Live Ongoing Online Class Alert (Join & Exit Anytime) • Pending Staff (Approved / Rejected / Re-interview) • Emergency Guardian Locator",
      action:
        "Headmaster oversees the entire institution from a unified Royal Maroon, Gold, and White left-sidebar command center with Staff Clock-In Verification, Emergency GPS Locator, Live CCTV, and deleted-member lockout protection.",
      image: "/assets/real/headmaster_desk.jpg"
    },
    {
      step: "SCENE 2 • TEACHER LIVE CLASSES, MULTI-FORMAT EXAMS & AI SCANNER",
      command: "Start Live Online Class -> Auto-Notifies Headmaster • Multi-Format Question Bank • AI OMR Scanner",
      action:
        "Teachers launch live interactive two-way online classes, build 6-format timed exams, mark tick-by-tick attendance, and submit lesson notes for Headmaster vetting.",
      image: "/assets/real/teacher_scanner.jpg"
    },
    {
      step: "SCENE 3 • SCHOOL-WIDE CURRENCY, 38-CURRENCY DEVELOPER FX & MULTI-GATEWAY FINANCE",
      command: "Accountant Preferred Country Currency -> Syncs Entire School • Developer 38-Currency Live FX Converter",
      action:
        "Accountant selects the school's preferred country currency reflected across every dashboard and audit, while the Developer monitors live global currency exchange rates across 38 currencies.",
      image: "/assets/real/accountant_finance.jpg"
    },
    {
      step: "SCENE 4 • SCHOOL CLINIC HOSPITAL TRANSFERS, HR, SECRETARY, STAFF & DIGITAL ID CARDS",
      command: "Clinic External Hospital Transfers Registry • Official Digital ID Cards (Student/Staff/Guardian/Alumni) • HR & Operations",
      action:
        "School Doctors and Nurses log clinical consultations and external hospital referrals; every member (excluding Developer) generates an Official Digital ID Card with live webcam passport capture.",
      image: "/assets/real/school_clinic_medical.jpg"
    },
    {
      step: "SCENE 5 • 32-LANGUAGE AI VOICE ASSISTANT, CAMERA TRANSLATOR & LIVE GUIDED TOUR",
      command: "Switch Language (e.g. Hindi) -> AI Voice Speaks Hindi • Camera Text Capture Translator • Live Tab-Switching Guide",
      action:
        "Switching the system language syncs the AI Voice Assistant automatically across 32 world languages, the Camera Translator interprets photographed text, and the Operating Guide switches dashboard tabs live as it speaks.",
      image: "/assets/real/developer_engineer.jpg"
    }
  ];

  return [
    {
      id: "MASTER",
      roleKey: "MASTER",
      badge: `COMPLETE ALL-12-ROLES MASTER FILM • AUTO-SYNCED v${SYSTEM_GUIDE_VERSION}`,
      title: "GBS School Management System — Complete Platform Walkthrough (All Portals & Latest Upgrades)",
      subtitle:
        "Headmaster • Teacher • Accountant • HR • School Clinic • Student • Parent • Secretary • Staff • Alumni • Inventory • Developer",
      videoSrc: "/videos/gbs_complete_system_roles_master_guide.mp4",
      poster: "/assets/real/headmaster_desk.jpg",
      accent: "#D4AF37",
      primaryMaroon: "#4A0404",
      route: "/login",
      durationLabel: `All 12 Portals • Auto-Updated v${SYSTEM_GUIDE_VERSION}`,
      exactCommands: SYSTEM_RELEASE_HIGHLIGHTS,
      scenes: masterScenes,
      highlights: SYSTEM_RELEASE_HIGHLIGHTS.slice(0, 5)
    },
    ...roleVideos
  ];
}

/**
 * Dynamically builds the Dashboard Architecture tab breakdown consumed by VideoPresentationEngine.jsx
 */
export function buildDynamicPresentationRoleDetails(roleInput) {
  const def = getRoleGuideDefinition(roleInput);
  return {
    dashboardPath: def.dashboardRoute,
    summary: `${def.subtitle} (Auto-synced Guide v${def.version} • ${def.tabs.length} verified tabs)`,
    keyTabs: def.tabs.map((t) => ({
      tabId: t.tabId,
      tabName: t.tabLabel,
      tabPurpose: t.purpose,
      actionButtons: (t.exactActions || []).map((act, idx) => ({
        name: `Action ${idx + 1}`,
        response: act
      }))
    }))
  };
}
