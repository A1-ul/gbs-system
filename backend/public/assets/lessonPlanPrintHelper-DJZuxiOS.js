import{j as r}from"./index-DvLBwF9m.js";import{a as b}from"./vendor-state-CrcowmQX.js";function _({isOpen:e,onClose:l,onSave:i,signatoryTitle:h="Headmaster / Academic Chancellor",signatoryName:u="Dr. Gabriel Osei",role:c="HEADMASTER"}){const d=b.useRef(null),[s,f]=b.useState(!1),[m,S]=b.useState("#0f2b5c"),[R,k]=b.useState(!1),[$,L]=b.useState(()=>{try{return localStorage.getItem(`gbs_signature_${c}`)||null}catch{return null}});if(b.useEffect(()=>{if(e&&d.current){const o=d.current,n=o.getContext("2d");n.lineCap="round",n.lineJoin="round",n.lineWidth=2.5,n.strokeStyle=m,n.fillStyle="#ffffff",n.fillRect(0,0,o.width,o.height)}},[e,m]),!e)return null;const w=o=>{const n=d.current;if(!n)return;const p=n.getBoundingClientRect(),y=o.touches?o.touches[0].clientX:o.clientX,v=o.touches?o.touches[0].clientY:o.clientY,g=n.getContext("2d");g.strokeStyle=m,g.lineWidth=2.5,g.beginPath(),g.moveTo(y-p.left,v-p.top),f(!0),k(!0)},C=o=>{if(!s)return;const n=d.current;if(!n)return;const p=n.getBoundingClientRect(),y=o.touches?o.touches[0].clientX:o.clientX,v=o.touches?o.touches[0].clientY:o.clientY,g=n.getContext("2d");g.lineTo(y-p.left,v-p.top),g.stroke()},x=()=>{f(!1)},D=()=>{const o=d.current;if(!o)return;const n=o.getContext("2d");n.fillStyle="#ffffff",n.fillRect(0,0,o.width,o.height),k(!1)},I=()=>{const o=d.current;if(!o||!R){alert("Please draw your signature in the signature box before saving.");return}const p={dataUrl:o.toDataURL("image/png"),signatoryName:u,signatoryTitle:h,role:c,signedAt:new Date().toISOString(),formattedDate:new Date().toLocaleString(),hash:`SIG-SHA256-${Math.random().toString(36).substring(2,10).toUpperCase()}-${Date.now().toString().slice(-4)}`};try{localStorage.setItem(`gbs_signature_${c}`,JSON.stringify(p)),L(JSON.stringify(p))}catch{}i&&i(p),l()};return r.jsx("div",{style:{position:"fixed",inset:0,background:"rgba(3, 7, 18, 0.88)",backdropFilter:"blur(8px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:9999999,padding:"20px"},children:r.jsxs("div",{style:{background:"linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",border:"1.5px solid rgba(212, 175, 55, 0.4)",borderRadius:"16px",maxWidth:"580px",width:"100%",padding:"24px",color:"#f8fafc",boxShadow:"0 25px 60px rgba(0,0,0,0.85)"},children:[r.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",borderBottom:"1px solid rgba(255,255,255,0.1)",paddingBottom:"14px",marginBottom:"18px"},children:[r.jsxs("div",{children:[r.jsxs("h3",{style:{margin:0,fontSize:"1.15rem",color:"#fbbf24",display:"flex",alignItems:"center",gap:"8px"},children:[r.jsx("span",{children:"✍️"})," OFFICIAL DIGITAL SIGNATURE & ENDORSEMENT"]}),r.jsx("p",{style:{margin:"4px 0 0",fontSize:"0.78rem",color:"#94a3b8"},children:"Affix authorized digital signature to weekly attendance registers, student report cards, and broadsheets."})]}),r.jsx("button",{type:"button",onClick:l,style:{background:"none",border:"none",color:"#94a3b8",fontSize:"1.3rem",cursor:"pointer"},children:"✕"})]}),r.jsxs("div",{style:{background:"rgba(15, 23, 42, 0.6)",border:"1px solid rgba(255, 255, 255, 0.08)",borderRadius:"10px",padding:"12px",marginBottom:"16px",display:"flex",justifyContent:"space-between",alignItems:"center"},children:[r.jsxs("div",{children:[r.jsx("span",{style:{fontSize:"0.72rem",color:"#94a3b8",display:"block"},children:"SIGNATORY IDENTITY:"}),r.jsx("strong",{style:{color:"#38bdf8",fontSize:"0.92rem"},children:u}),r.jsx("div",{style:{fontSize:"0.75rem",color:"#fbbf24"},children:h})]}),r.jsxs("div",{style:{display:"flex",gap:"8px",alignItems:"center"},children:[r.jsx("span",{style:{fontSize:"0.75rem",color:"#94a3b8"},children:"Ink:"}),r.jsx("button",{type:"button",onClick:()=>S("#0f2b5c"),"aria-label":"Official Blue Ink",style:{width:"22px",height:"22px",borderRadius:"50%",background:"#0f2b5c",border:m==="#0f2b5c"?"2px solid #fbbf24":"1px solid #fff",cursor:"pointer"}}),r.jsx("button",{type:"button",onClick:()=>S("#000000"),"aria-label":"Executive Black Ink",style:{width:"22px",height:"22px",borderRadius:"50%",background:"#000000",border:m==="#000000"?"2px solid #fbbf24":"1px solid #fff",cursor:"pointer"}})]})]}),r.jsxs("div",{style:{marginBottom:"14px",position:"relative"},children:[r.jsx("label",{style:{display:"block",fontSize:"0.75rem",fontWeight:700,color:"#cbd5e1",marginBottom:"6px"},children:"Draw Signature Here (Mouse, Stylus, or Touch Screen):"}),r.jsx("div",{style:{borderRadius:"10px",overflow:"hidden",border:"2px dashed rgba(212, 175, 55, 0.5)",background:"#ffffff"},children:r.jsx("canvas",{ref:d,width:530,height:170,onMouseDown:w,onMouseMove:C,onMouseUp:x,onMouseLeave:x,onTouchStart:w,onTouchMove:C,onTouchEnd:x,style:{width:"100%",height:"170px",display:"block",cursor:"crosshair",touchAction:"none"}})}),r.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:"6px"},children:[r.jsx("span",{style:{fontSize:"0.72rem",color:"#64748b"},children:"Signature Line: ____________________________________"}),r.jsx("button",{type:"button",onClick:D,style:{background:"rgba(239, 68, 68, 0.15)",border:"1px solid #ef4444",color:"#f87171",borderRadius:"6px",padding:"3px 10px",fontSize:"0.72rem",fontWeight:700,cursor:"pointer"},children:"🔄 Clear & Redraw"})]})]}),$&&r.jsxs("div",{style:{padding:"8px 12px",background:"rgba(16, 185, 129, 0.12)",border:"1px solid rgba(16, 185, 129, 0.3)",borderRadius:"8px",fontSize:"0.75rem",color:"#d1fae5",marginBottom:"16px",display:"flex",alignItems:"center",gap:"8px"},children:[r.jsx("span",{children:"✓"}),r.jsxs("span",{children:["A verified digital signature for ",r.jsx("strong",{children:c})," is registered on file. Re-signing above will update your registered signature."]})]}),r.jsxs("div",{style:{display:"flex",gap:"10px",justifyContent:"flex-end"},children:[r.jsx("button",{type:"button",onClick:l,style:{padding:"9px 18px",background:"rgba(255, 255, 255, 0.08)",border:"1px solid rgba(255, 255, 255, 0.2)",borderRadius:"8px",color:"#cbd5e1",fontWeight:700,cursor:"pointer"},children:"Cancel"}),r.jsx("button",{type:"button",onClick:I,style:{padding:"9px 24px",background:"linear-gradient(135deg, #f59e0b 0%, #10b981 100%)",border:"none",borderRadius:"8px",color:"#000",fontWeight:900,cursor:"pointer",boxShadow:"0 4px 15px rgba(245, 158, 11, 0.4)"},children:"✍️ Adopt & Affix Signature"})]})]})})}const N=[{key:"contentStandard",label:"Content Standard",group:"Curriculum Alignment",prompt:"Enter the authentic NaCCA Content Standard from your approved curriculum (never fabricate codes).",placeholder:"e.g. B8.2.2.1 Demonstrate understanding of solving linear equations in one variable..."},{key:"learningIndicator",label:"Learning Indicator",group:"Curriculum Alignment",prompt:"State the specific curriculum learning indicator targeted in this lesson.",placeholder:"e.g. B8.2.2.1.1 Model and solve linear equations in one variable using balance models..."},{key:"performanceIndicator",label:"Performance Indicator",group:"Curriculum Alignment",prompt:"Describe the observable evidence showing learners have achieved the indicator.",placeholder:"e.g. Learners accurately solve at least 4 of 5 two-step linear equations and check solutions."},{key:"coreCompetencies",label:"Core Competencies",group:"Curriculum Alignment",prompt:"Select the Ghana NaCCA core competencies actively developed during this lesson."},{key:"curriculumReferences",label:"Relevant Curriculum References",group:"Curriculum Alignment",prompt:"Cite the exact NaCCA syllabus document, page number, and approved learner textbook pages.",placeholder:"e.g. NaCCA Common Core Mathematics Curriculum (JHS 1-3), Strand 2; Approved Learner Book pp. 42-46"},{key:"previousKnowledge",label:"Previous Knowledge",group:"Preparation & Pedagogy",prompt:"What prior concepts, skills, or everyday experiences do learners already bring to this lesson?",placeholder:"e.g. Learners can simplify algebraic terms and use inverse arithmetic operations with integers."},{key:"teachingLearningResources",label:"Teaching & Learning Resources (TLRs)",group:"Preparation & Pedagogy",prompt:"List physical manipulatives, charts, local materials, apparatus, or digital tools needed.",placeholder:"e.g. Balance-scale visual cards, coloured counters, whiteboard, structured pair worksheets"},{key:"teachingLearningMethods",label:"Teaching & Learning Methods",group:"Preparation & Pedagogy",prompt:"Choose learner-centred methods suited to your subject and explain how they will be applied."},{key:"differentiatedLearning",label:"Differentiated Learning",group:"Preparation & Pedagogy",prompt:"Plan scaffolding for struggling learners, extension tasks for fast finishers, and inclusive/SEN adaptations.",placeholder:"Support: worked cue cards & visual prompts. Extension: multi-step word problems. Inclusion: oral explanation & large print."},{key:"expectedLearningOutcomes",label:"Expected Learning Outcomes",group:"Lesson Delivery",prompt:"State clear, measurable outcomes describing what learners will be able to do by the end of the lesson.",placeholder:"By the end of the lesson, learners will be able to: (1) ..., (2) ..., (3) ..."},{key:"teacherActivities",label:"Teacher Activities (What to Say, Model & Guide)",group:"Lesson Delivery",prompt:"Detail your starter hook, explanations, demonstrations, key questions, safety checks, and coaching steps.",placeholder:"1. Starter (10 mins): ... 2. Demonstration (15 mins): ... 3. Guided Coaching (25 mins): ..."},{key:"learnerActivities",label:"Learner Activities (Active Hands-On Tasks)",group:"Lesson Delivery",prompt:"Specify what learners actively do individually, in pairs, and in groups (investigate, discuss, solve, build, present).",placeholder:"1. Pair warm-up discussion... 2. Manipulate materials / solve guided tasks... 3. Present & explain steps..."},{key:"assessmentEvaluation",label:"Assessment / Evaluation",group:"Closure & Follow-Up",prompt:"Specify oral checks, observation checklists, practical tasks, or exit questions verifying Expected Learning Outcomes.",placeholder:"Oral probing during modelling, pair-work checklist, and 3-item exit ticket checking accuracy and explanation."},{key:"conclusionPlenary",label:"Conclusion / Plenary",group:"Closure & Follow-Up",prompt:"Explain how you will summarise core ideas, address common misconceptions, and invite learner recap.",placeholder:"Learners restate key steps in their own words and analyse one common misconception together."},{key:"assignmentHomework",label:"Assignment / Homework",group:"Closure & Follow-Up",prompt:"Give meaningful, manageable take-home practice or community inquiry linked to the lesson.",placeholder:"Solve 4 practice items and create 1 everyday real-life example to share next lesson."},{key:"teacherReflection",label:"Teacher's Reflection (Post-Teaching)",group:"Post-Teaching Reflection",prompt:"Record ONLY after teaching the lesson: What worked well? Which learners needed extra help? What will you adjust next time?",placeholder:"Leave blank before teaching. Record honest classroom observations after delivering the lesson."}];function t(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function a(e,l="—"){const i=String(e??"").trim();return i?t(i).replace(/\n/g,"<br/>"):`<span style="color:#64748b;font-style:italic;">${t(l)}</span>`}function A(e,l=""){const h=(Array.isArray(e)?e.filter(Boolean):e?[String(e)]:[]).map(c=>`<span class="pill">${t(c)}</span>`).join(" "),u=l?`<div style="margin-top:6px;">${a(l)}</div>`:"";return(h||'<span style="color:#64748b;font-style:italic;">None specified</span>')+u}function j(e){switch(String(e||"").toUpperCase()){case"VETTED_APPROVED":return{label:"Vetted & Approved",color:"#059669",bg:"#ecfdf5",border:"#10b981"};case"REVISION_REQUIRED":return{label:"Corrections Requested",color:"#dc2626",bg:"#fef2f2",border:"#ef4444"};case"UNDER_REVIEW":return{label:"Under Supervisor Review",color:"#d97706",bg:"#fffbeb",border:"#f59e0b"};case"PENDING_VETTING":return{label:"Submitted — Pending Vetting",color:"#0284c7",bg:"#f0f9ff",border:"#0ea5e9"};default:return{label:"Draft (Not Submitted)",color:"#475569",bg:"#f1f5f9",border:"#94a3b8"}}}function P(e={},l="GBS School Management System"){const i=j(e.status),u={YEARLY_PLAN:"Yearly Academic Scheme of Work",TERMLY_PLAN:"Termly Scheme of Work",WEEKLY_PLAN:"Weekly Instructional Plan",LESSON_NOTES:"NaCCA Learner-Centred Lesson Notes"}[e.planType]||"Lesson Plan / Lesson Notes",c=e.sectionComments&&typeof e.sectionComments=="object"?Object.entries(e.sectionComments).filter(([,s])=>String(s||"").trim()):[],d=Array.isArray(e.reviewHistory)?e.reviewHistory:[];return`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${t(e.title||"Lesson Notes")} — ${t(l)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 11pt; line-height: 1.45; }
  .header { border-bottom: 3px solid #081833; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .school { font-size: 15pt; font-weight: 900; color: #081833; text-transform: uppercase; letter-spacing: 0.4px; }
  .doc-type { font-size: 10pt; font-weight: 700; color: #1d4ed8; margin-top: 2px; }
  .status-stamp { border: 2px solid ${i.border}; background: ${i.bg}; color: ${i.color}; padding: 6px 12px; border-radius: 6px; font-weight: 800; font-size: 9pt; text-align: right; white-space: nowrap; }
  .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 9.5pt; }
  .meta-table td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
  .meta-label { font-weight: 800; color: #334155; background: #f8fafc; width: 17%; }
  .section-title { background: #081833; color: #f6dd84; font-weight: 800; font-size: 10pt; padding: 6px 10px; margin: 12px 0 6px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.4px; }
  .content-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 9.8pt; }
  .content-table th, .content-table td { border: 1px solid #cbd5e1; padding: 8px 10px; vertical-align: top; text-align: left; }
  .content-table th { width: 26%; background: #f1f5f9; color: #0f172a; font-weight: 800; }
  .pill { display: inline-block; padding: 2px 8px; margin: 2px 4px 2px 0; border-radius: 999px; background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; font-size: 8.5pt; font-weight: 700; }
  .vetting-box { border: 2px solid ${i.border}; background: ${i.bg}; border-radius: 8px; padding: 10px 12px; margin-top: 14px; page-break-inside: avoid; }
  .history-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 8.8pt; }
  .history-table th, .history-table td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
  .history-table th { background: #f8fafc; }
  .footer { margin-top: 16px; border-top: 1px solid #cbd5e1; padding-top: 8px; font-size: 8.5pt; color: #475569; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="school">${t(l)}</div>
      <div class="doc-type">${t(u)} • Ghana NaCCA Learner-Centred Format</div>
      <div style="font-size:11.5pt;font-weight:800;margin-top:4px;color:#0f172a;">${t(e.title||"Untitled Lesson Note")}</div>
    </div>
    <div class="status-stamp">
      ${t(i.label)}<br/>
      <span style="font-weight:600;font-size:8pt;">Revision #${t(e.revisionNumber||1)}</span>
    </div>
  </div>

  <table class="meta-table">
    <tr>
      <td class="meta-label">Subject</td><td>${t(e.subjectName||"—")}</td>
      <td class="meta-label">Class / Level</td><td>${t(e.className||"—")}</td>
      <td class="meta-label">Term / Week</td><td>${t(e.term||"—")} • ${t(e.weekNumber||"—")}</td>
    </tr>
    <tr>
      <td class="meta-label">Lesson Date</td><td>${t(e.lessonDate||"—")}</td>
      <td class="meta-label">Duration</td><td>${t(e.durationMinutes||60)} Minutes</td>
      <td class="meta-label">Teacher</td><td>${t(e.teacherName||"—")}</td>
    </tr>
    <tr>
      <td class="meta-label">Strand</td><td>${t(e.strand||"—")}</td>
      <td class="meta-label">Sub-Strand</td><td>${t(e.subStrand||"—")}</td>
      <td class="meta-label">Topic</td><td><strong>${t(e.topic||"—")}</strong></td>
    </tr>
  </table>

  <div class="section-title">1. Curriculum Standards, Indicators &amp; Competencies (NaCCA)</div>
  <table class="content-table">
    <tr><th>Content Standard</th><td>${a(e.contentStandard)}</td></tr>
    <tr><th>Learning Indicator</th><td>${a(e.learningIndicator)}</td></tr>
    <tr><th>Performance Indicator</th><td>${a(e.performanceIndicator)}</td></tr>
    <tr><th>Core Competencies</th><td>${A(e.coreCompetencies)}</td></tr>
    <tr><th>Relevant Curriculum References</th><td>${a(e.curriculumReferences||e.curriculumReference)}</td></tr>
  </table>

  <div class="section-title">2. Preparation, Resources, Methods &amp; Differentiated Learning</div>
  <table class="content-table">
    <tr><th>Previous Knowledge</th><td>${a(e.previousKnowledge)}</td></tr>
    <tr><th>Teaching &amp; Learning Resources</th><td>${a(e.teachingLearningResources)}</td></tr>
    <tr><th>Teaching &amp; Learning Methods</th><td>${A(e.teachingLearningMethods,e.teachingLearningMethodsNotes)}</td></tr>
    <tr><th>Differentiated Learning</th><td>${a(e.differentiatedLearning)}</td></tr>
  </table>

  <div class="section-title">3. Instructional Delivery, Assessment, Closure &amp; Homework</div>
  <table class="content-table">
    <tr><th>Expected Learning Outcomes</th><td>${a(e.expectedLearningOutcomes||e.learningObjectives)}</td></tr>
    <tr><th>Teacher Activities</th><td>${a(e.teacherActivities)}</td></tr>
    <tr><th>Learner Activities</th><td>${a(e.learnerActivities)}</td></tr>
    <tr><th>Assessment / Evaluation</th><td>${a(e.assessmentEvaluation)}</td></tr>
    <tr><th>Conclusion / Plenary</th><td>${a(e.conclusionPlenary)}</td></tr>
    <tr><th>Assignment / Homework</th><td>${a(e.assignmentHomework)}</td></tr>
  </table>

  <div class="section-title">4. Teacher's Reflection (Post-Lesson Record)</div>
  <table class="content-table">
    <tr><th>Post-Teaching Reflection</th><td>${a(e.teacherReflection,"To be recorded by the teacher after delivering the lesson in class.")}</td></tr>
  </table>

  <div class="vetting-box">
    <div style="font-weight:900;color:${i.color};margin-bottom:4px;">SUPERVISOR / HEADMASTER VETTING ENDORSEMENT</div>
    <div><strong>Status:</strong> ${t(i.label)} &nbsp;|&nbsp; <strong>Vetted By:</strong> ${t(e.vettedBy||"Awaiting Supervisor Review")} &nbsp;|&nbsp; <strong>Date:</strong> ${e.vettedAt?t(new Date(e.vettedAt).toLocaleString()):"—"}</div>
    <div style="margin-top:6px;"><strong>Supervisor Remarks:</strong> ${a(e.headmasterRemarks,"No supervisory remarks recorded yet.")}</div>
    ${c.length>0?`<div style="margin-top:8px;"><strong>Section-Specific Comments:</strong><ul style="margin:4px 0 0 18px;padding:0;">${c.map(([s,f])=>`<li><strong>${t(s)}:</strong> ${t(f)}</li>`).join("")}</ul></div>`:""}
  </div>

  ${d.length>0?`
    <div class="section-title">5. Chronological Vetting &amp; Revision Audit Trail</div>
    <table class="history-table">
      <thead><tr><th>Date &amp; Time</th><th>Rev</th><th>Action / Status</th><th>Actor</th><th>Notes</th></tr></thead>
      <tbody>
        ${d.map(s=>`
          <tr>
            <td>${s.timestamp?t(new Date(s.timestamp).toLocaleString()):"—"}</td>
            <td>#${t(s.revisionNumber||1)}</td>
            <td>${t(s.action||s.statusAfter||"")}</td>
            <td>${t(s.actorName||"")} (${t(s.actorRole||"")})</td>
            <td>${t(s.remarks||"")}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `:""}

  <div class="footer">
    <span>Ref ID: ${t(e.id||"DRAFT")}</span>
    <span>Generated via GBS School Management System • ${t(new Date().toLocaleString())}</span>
  </div>
</body>
</html>`}export{_ as D,N,P as b,j as g};
