import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useLocation, useInRouterContext } from "react-router-dom";
import apiClient from "../../api/client/apiClient";
import { getServerBaseUrl } from "../../api/client/apiConfig";
import { getActiveAuthToken, isDemoSandboxMode } from "../../utils/tokenStorage";
import { acquireCameraStream, attachStreamToVideo } from "../../utils/universalCameraEngine";
import { performSmartBack } from "../../utils/globalNavigationScrollManager";

const DEFAULT_TOPIC_VIDEOS = [
  {
    id: "VID-TOPIC-1001",
    title: "Introduction to Quadratic Equations & Factorization Methods",
    subject: "Core Mathematics",
    className: "JHS 3 / SHS 1",
    teacherName: "Mrs. Sarah Teacher (Mathematics Faculty)",
    teacherEmail: "teacher@gbs.com",
    absenceNote:
      "Dear students, I am away attending the Regional STEM Curriculum Workshop today. Please play and watch this complete topic introduction video carefully, take notes in your exercise books, and complete Practice Exercise 4A before our next class.",
    videoUrl: "/videos/video2_teacher_role_guide.mp4",
    videoSourceType: "UPLOADED_VIDEO",
    fileName: "Quadratic_Equations_Topic_Intro.mp4",
    durationLabel: "14 mins",
    uploadedAt: new Date(Date.now() - 3600000 * 5).toISOString(),
    viewsCount: 18,
    watchedBy: ["Alex Student (JHS 3)", "Ama Mensah (SHS 1)"],
    studentComments: [
      {
        id: "CMT-1",
        studentName: "Alex Student",
        comment: "Thank you teacher! We watched the video in class and understood the factorization steps.",
        createdAt: new Date(Date.now() - 3600000 * 2).toISOString()
      }
    ]
  },
  {
    id: "VID-TOPIC-1002",
    title: "Photosynthesis, Cellular Respiration & Leaf Structure Lab Preview",
    subject: "Integrated Science",
    className: "JHS 2 / SHS 1 Science",
    teacherName: "Dr. Robert Vance (Science Department)",
    teacherEmail: "teacher@gbs.com",
    absenceNote:
      "Class, please watch this visual topic introduction in my absence to understand how chlorophyll traps light energy during the light-dependent stage of photosynthesis.",
    videoUrl: "/videos/video3_student_role_guide.mp4",
    videoSourceType: "UPLOADED_VIDEO",
    fileName: "Photosynthesis_Class_Topic_Intro.mp4",
    durationLabel: "10 mins",
    uploadedAt: new Date(Date.now() - 3600000 * 24).toISOString(),
    viewsCount: 27,
    watchedBy: ["Alex Student (JHS 3)", "Kwame Boateng (JHS 2)", "Esi Mansa (SHS 1)"],
    studentComments: []
  }
];

const MAX_UPLOAD_BYTES = 80 * 1024 * 1024; // 80 MB direct binary upload limit

function persistVideosMetadataSafely(list) {
  try {
    if (!Array.isArray(list)) return;
    // Never write giant inline base64 payloads into 5MB localStorage quota
    const compact = list
      .filter((v) => v && typeof v === "object")
      .slice(0, 40)
      .map((v) => {
        const urlStr = String(v.videoUrl || "");
        if (urlStr.startsWith("data:") && urlStr.length > 65000) {
          return { ...v, videoUrl: v.storedFileName ? `/api/v1/topic-videos/${v.id}/media` : "" };
        }
        return v;
      });
    localStorage.setItem("gbs_class_topic_videos", JSON.stringify(compact));
  } catch { }
}

function formatWatchedByList(watchedBy) {
  if (!Array.isArray(watchedBy)) return [];
  return watchedBy
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      if (entry && typeof entry === "object") {
        return String(entry.studentName || entry.name || entry.studentEmail || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

function resolvePlayableVideoUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("blob:") || /^https?:\/\//i.test(url)) {
    return url;
  }
  if (url.startsWith("/api/v1/topic-videos/")) {
    const token = getActiveAuthToken();
    const base = getServerBaseUrl();
    const full = `${base}${url}`;
    if (!token) return full;
    const sep = full.includes("?") ? "&" : "?";
    return `${full}${sep}token=${encodeURIComponent(token)}`;
  }
  return url;
}

function RouterAwareTopicBackButton({ onBack, label = "Back", variant = "gold", testId = "topic-video-back-btn" }) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return (
      <button
        type="button"
        data-testid={testId}
        onClick={() => {
          if (typeof onBack === "function") onBack();
          else if (typeof window !== "undefined") window.history.back();
        }}
        style={getBackButtonStyle(variant)}
        aria-label="Return to previous page"
      >
        <span aria-hidden="true">←</span>
        <span>{label}</span>
      </button>
    );
  }
  return <RouterTopicBackInner onBack={onBack} label={label} variant={variant} testId={testId} />;
}

function RouterTopicBackInner({ onBack, label, variant, testId }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={() => {
        if (typeof onBack === "function") {
          onBack();
        } else {
          performSmartBack(navigate, location);
        }
      }}
      style={getBackButtonStyle(variant)}
      aria-label="Return to previous page"
    >
      <span aria-hidden="true">←</span>
      <span>{label}</span>
    </button>
  );
}

function getBackButtonStyle(variant) {
  if (variant === "outline") {
    return {
      display: "inline-flex",
      alignItems: "center",
      gap: "7px",
      padding: "10px 16px",
      borderRadius: "10px",
      border: "1.5px solid #4A0404",
      background: "#FFFFFF",
      color: "#4A0404",
      fontWeight: 900,
      fontSize: "0.9rem",
      cursor: "pointer",
      minHeight: "42px"
    };
  }
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "10px 18px",
    borderRadius: "10px",
    border: "2px solid #F8D26E",
    background: "linear-gradient(135deg, #F8D26E, #D4AF37)",
    color: "#111827",
    fontWeight: 900,
    fontSize: "0.92rem",
    cursor: "pointer",
    minHeight: "42px",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.22)"
  };
}

export default function ClassTopicVideoPlatform({
  mode = "TEACHER", // "TEACHER" | "STUDENT"
  currentUser = {},
  defaultClassName = "JHS 3 / SHS 1",
  onBack = null
}) {
  const isTeacher = String(mode).toUpperCase() === "TEACHER";
  const userFullName =
    `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim() ||
    currentUser?.name ||
    currentUser?.email ||
    (isTeacher ? "Faculty Educator" : "Enrolled Student");

  const [videos, setVideos] = useState(() => {
    const isDemo = isDemoSandboxMode();
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_class_topic_videos") || "null");
      if (Array.isArray(saved) && saved.length > 0) {
        return isDemo ? saved : saved.filter((v) => !String(v?.id || "").startsWith("VID-TOPIC-"));
      }
    } catch { }
    return isDemo ? DEFAULT_TOPIC_VIDEOS : [];
  });

  const [selectedVideo, setSelectedVideo] = useState(() => videos[0] || (isDemoSandboxMode() ? DEFAULT_TOPIC_VIDEOS[0] : null));
  const [playbackRate, setPlaybackRate] = useState(1);
  const [filterClass, setFilterClass] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusMessage, setStatusMessage] = useState(null);

  // Teacher Upload Form State
  const [uploadMethod, setUploadMethod] = useState("FILE"); // "FILE" | "RECORD" | "URL"
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("Core Mathematics");
  const [className, setClassName] = useState(defaultClassName || "JHS 3 / SHS 1");
  const [absenceNote, setAbsenceNote] = useState(
    "Dear students, please play and watch this topic introduction video carefully in my absence, write down key points in your notebooks, and leave any questions below."
  );
  const [selectedVideoFile, setSelectedVideoFile] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState("");
  const [videoDataUrl, setVideoDataUrl] = useState("");
  const [videoFileName, setVideoFileName] = useState("");
  const [videoFileSizeLabel, setVideoFileSizeLabel] = useState("");
  const [customVideoUrl, setCustomVideoUrl] = useState("");
  const [durationLabel, setDurationLabel] = useState("12 mins");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);

  // Browser Webcam Recording State (for Teacher)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [savedRecordings, setSavedRecordings] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gbs_teacher_saved_recordings") || "[]");
      if (Array.isArray(saved)) return saved;
    } catch { }
    return [];
  });
  const [pendingPermissionRecording, setPendingPermissionRecording] = useState(null);

  // Refs for file picker, smooth scrolling, and media recording
  const topAnchorRef = useRef(null);
  const uploadStudioRef = useRef(null);
  const theaterSectionRef = useRef(null);
  const playlistScrollRef = useRef(null);
  const bottomAnchorRef = useRef(null);
  const fileInputRef = useRef(null);

  const liveCamVideoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const recordingSecondsRef = useRef(0);
  const fallbackCanvasAnimRef = useRef(null);
  const mainPlayerRef = useRef(null);
  const selectedVideoIdRef = useRef(selectedVideo?.id || null);
  selectedVideoIdRef.current = selectedVideo?.id || null;

  // Student Feedback / Question State
  const [studentCommentText, setStudentCommentText] = useState("");
  const [submittingWatch, setSubmittingWatch] = useState(false);

  const scrollToRef = (refObj) => {
    try {
      if (refObj?.current) {
        refObj.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch { }
  };

  const revokeLocalPreview = () => {
    if (localPreviewUrl && localPreviewUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(localPreviewUrl);
      } catch { }
    }
    setLocalPreviewUrl("");
  };

  const syncVideos = useCallback(async () => {
    try {
      const res = await apiClient.get("/topic-videos");
      const serverVideos = res.data?.data?.videos;
      if (Array.isArray(serverVideos)) {
        const merged = [...serverVideos];
        if (isDemoSandboxMode()) {
          for (const defVid of DEFAULT_TOPIC_VIDEOS) {
            if (!merged.some((v) => v.id === defVid.id)) {
              merged.push(defVid);
            }
          }
        }
        setVideos(merged);
        persistVideosMetadataSafely(merged);
        const currentSelId = selectedVideoIdRef.current;
        if (!currentSelId && merged.length > 0) {
          setSelectedVideo(merged[0]);
        } else if (currentSelId) {
          const updatedSelected = merged.find((v) => v.id === currentSelId);
          setSelectedVideo(updatedSelected || merged[0] || null);
        } else if (merged.length === 0) {
          setSelectedVideo(null);
        }
        return;
      }
    } catch { }
  }, []);

  useEffect(() => {
    syncVideos();
    const handleStorageOrCustom = () => syncVideos();
    window.addEventListener("gbs_topic_videos_updated", handleStorageOrCustom);
    window.addEventListener("storage", handleStorageOrCustom);
    const interval = setInterval(syncVideos, 12000);
    return () => {
      window.removeEventListener("gbs_topic_videos_updated", handleStorageOrCustom);
      window.removeEventListener("storage", handleStorageOrCustom);
      clearInterval(interval);
      stopCameraStream();
    };
  }, [syncVideos]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(localPreviewUrl);
        } catch { }
      }
    };
  }, [localPreviewUrl]);

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (fallbackCanvasAnimRef.current) {
      clearInterval(fallbackCanvasAnimRef.current);
      fallbackCanvasAnimRef.current = null;
    }
    if (liveCamVideoRef.current && liveCamVideoRef.current.srcObject) {
      const stream = liveCamVideoRef.current.srcObject;
      stream.getTracks().forEach((t) => t.stop());
      liveCamVideoRef.current.srcObject = null;
    }
  };

  // Creates a live 30fps Classroom Digital Chalkboard stream when hardware webcam is unavailable
  const createFallbackClassroomStream = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    let frame = 0;

    const drawFrame = () => {
      frame += 1;
      const grad = ctx.createLinearGradient(0, 0, 640, 360);
      grad.addColorStop(0, "#2D0303");
      grad.addColorStop(1, "#4A0404");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 640, 360);

      ctx.strokeStyle = "#D4AF37";
      ctx.lineWidth = 3;
      ctx.strokeRect(16, 16, 608, 328);

      ctx.fillStyle = frame % 30 < 18 ? "#ef4444" : "#991b1b";
      ctx.beginPath();
      ctx.arc(42, 42, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 15px Georgia, serif";
      ctx.fillText(`LIVE TEACHER LESSON RECORDING • ${recordingSecondsRef.current}s`, 60, 47);

      ctx.fillStyle = "#F8D26E";
      ctx.font = "bold 20px Georgia, serif";
      ctx.fillText(title.trim() || `${subject} — Live Topic Instruction`, 38, 105);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 15px Georgia, serif";
      ctx.fillText(`Class: ${className} • Subject: ${subject}`, 38, 138);

      ctx.fillStyle = "#FEF3C7";
      ctx.font = "14px Georgia, serif";
      ctx.fillText(`Instructor: ${userFullName}`, 38, 170);
      ctx.fillText("Status: Capturing Teacher Lesson Presentation...", 38, 200);

      for (let i = 0; i < 28; i++) {
        const barH = 12 + Math.abs(Math.sin((frame + i * 4) * 0.18)) * 42;
        ctx.fillStyle = i % 2 === 0 ? "#D4AF37" : "#F8D26E";
        ctx.fillRect(38 + i * 18, 285 - barH, 11, barH);
      }

      ctx.fillStyle = "#E2E8F0";
      ctx.font = "12px monospace";
      ctx.fillText(`Timestamp: ${new Date().toLocaleTimeString()} • GBS Smart Classroom Studio`, 38, 320);
    };

    drawFrame();
    fallbackCanvasAnimRef.current = setInterval(drawFrame, 33);
    return canvas.captureStream(30);
  };

  const attachSelectedVideoFile = (file) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setStatusMessage({
        type: "error",
        text: `Video "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds the 80 MB maximum upload limit. Please compress or trim the video and try again.`
      });
      return;
    }

    revokeLocalPreview();
    const previewBlobUrl = URL.createObjectURL(file);
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);

    setSelectedVideoFile(file);
    setLocalPreviewUrl(previewBlobUrl);
    setVideoDataUrl("");
    setVideoFileName(file.name);
    setVideoFileSizeLabel(`${sizeMb} MB`);
    setDurationLabel(`Video File (${sizeMb} MB)`);
    setStatusMessage({
      type: "success",
      text: `✓ Video file "${file.name}" (${sizeMb} MB) selected! Preview it below, then click "Publish Video to Class Platform".`
    });
  };

  const handleVideoFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) attachSelectedVideoFile(file);
  };

  const handleClearSelectedVideo = () => {
    revokeLocalPreview();
    setSelectedVideoFile(null);
    setVideoDataUrl("");
    setVideoFileName("");
    setVideoFileSizeLabel("");
    setUploadProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleResetUploadForm = () => {
    stopCameraStream();
    setIsRecording(false);
    handleClearSelectedVideo();
    setTitle("");
    setCustomVideoUrl("");
    setDurationLabel("12 mins");
    setAbsenceNote(
      "Dear students, please play and watch this topic introduction video carefully in my absence, write down key points in your notebooks, and leave any questions below."
    );
    setStatusMessage(null);
  };

  const handleStartRecording = async () => {
    setStatusMessage(null);
    let stream = null;
    try {
      const acquired = await acquireCameraStream({
        facingMode: "user",
        audio: true,
        width: 1280,
        height: 720
      });
      stream = acquired.stream;
    } catch {
      stream = null;
    }

    if (!stream) {
      stream = createFallbackClassroomStream();
    }

    if (liveCamVideoRef.current) {
      await attachStreamToVideo(liveCamVideoRef.current, stream, { muted: true });
    }

    recordedChunksRef.current = [];
    recordingSecondsRef.current = 0;
    setRecordingSeconds(0);

    try {
      const mimeType =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.("video/webm;codecs=vp8")
          ? "video/webm;codecs=vp8"
          : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.("video/webm")
            ? "video/webm"
            : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const elapsedSec = Math.max(1, recordingSecondsRef.current);
        const durText = elapsedSec >= 60 ? `${Math.round(elapsedSec / 60)} min (${elapsedSec}s) recorded` : `${elapsedSec} secs recorded`;
        const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || "");
          const fileName = `Teacher_Live_Topic_Recording_${Date.now()}.webm`;
          setVideoDataUrl(dataUrl);
          setVideoFileName(fileName);
          setDurationLabel(durText);

          const savedRecordItem = {
            id: `REC-DRAFT-${Date.now()}`,
            title: title.trim() || `${subject} — Recorded Topic Lesson (${new Date().toLocaleTimeString()})`,
            subject: subject.trim() || "Core Mathematics",
            className: className.trim() || defaultClassName || "JHS 3 / SHS 1",
            teacherName: userFullName,
            teacherEmail: currentUser?.email || "teacher@gbs.com",
            absenceNote: absenceNote.trim(),
            videoUrl: dataUrl,
            videoSourceType: "LIVE_RECORDING",
            fileName,
            durationLabel: durText,
            recordedAt: new Date().toISOString(),
            status: "SAVED_AWAITING_PERMISSION"
          };

          setSavedRecordings((prev) => {
            const next = [savedRecordItem, ...prev].slice(0, 10);
            try {
              const smallOnly = next.filter((r) => String(r.videoUrl || "").length < 1500000);
              localStorage.setItem("gbs_teacher_saved_recordings", JSON.stringify(smallOnly));
            } catch { }
            return next;
          });

          setPendingPermissionRecording(savedRecordItem);
          setStatusMessage({
            type: "success",
            text: `💾 Recording saved (${durText})! Review your video in the confirmation prompt and click "Grant Permission & Publish Video".`
          });
        };
        reader.readAsDataURL(blob);
        stopCameraStream();
      };

      recorder.start(250);
      setIsRecording(true);
      recordTimerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
    } catch {
      stopCameraStream();
      setStatusMessage({
        type: "error",
        text: "Unable to initialize video recorder on this browser."
      });
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      stopCameraStream();
    }
    setIsRecording(false);
  };

  const handleDownloadSavedRecording = (recItem) => {
    if (!recItem || !recItem.videoUrl) return;
    const link = document.createElement("a");
    link.href = resolvePlayableVideoUrl(recItem.videoUrl);
    link.download = recItem.fileName || `${(recItem.title || "Teacher_Recording").replace(/[^a-zA-Z0-9]+/g, "_")}.webm`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setStatusMessage({
      type: "success",
      text: `📥 Downloaded saved recording "${recItem.fileName}" to your device.`
    });
  };

  const handleGrantPermissionAndPublishRecording = async (recItem) => {
    if (!recItem) return;
    const cleanTitle = String(recItem.title || title || "").trim();
    if (!cleanTitle) {
      setStatusMessage({ type: "error", text: "Please enter a Lesson / Topic Title before publishing." });
      return;
    }

    setUploading(true);
    setUploadProgress(20);
    setStatusMessage({
      type: "info",
      text: "⏳ Uploading & Publishing Recorded Lesson to Class Platform..."
    });

    const publishPayload = {
      title: cleanTitle,
      subject: String(recItem.subject || subject || "Core Mathematics").trim(),
      className: String(recItem.className || className || defaultClassName).trim(),
      teacherName: userFullName,
      teacherEmail: currentUser?.email || "teacher@gbs.com",
      absenceNote: String(recItem.absenceNote || absenceNote).trim(),
      videoUrl: recItem.videoUrl,
      videoSourceType: "LIVE_RECORDING",
      fileName: recItem.fileName || `Teacher_Recording_${Date.now()}.webm`,
      durationLabel: recItem.durationLabel || "Recorded Lesson"
    };

    try {
      const res = await apiClient.post("/topic-videos", publishPayload, { timeout: 90000 });
      const created = res.data?.data?.video;
      if (!created) {
        throw new Error("Server did not return the published video confirmation.");
      }

      const updated = [created, ...videos.filter((v) => v.id !== created.id)];
      setVideos(updated);
      setSelectedVideo(created);
      persistVideosMetadataSafely(updated);
      window.dispatchEvent(new CustomEvent("gbs_topic_videos_updated", { detail: created }));
      window.dispatchEvent(new Event("storage"));

      setSavedRecordings((prev) =>
        prev.map((r) => (r.id === recItem.id ? { ...r, status: "PUBLISHED_WITH_PERMISSION" } : r))
      );

      setPendingPermissionRecording(null);
      handleResetUploadForm();
      setStatusMessage({
        type: "success",
        text: `✅ Notice of Work Done: Video "${created.title}" Uploaded & Published Successfully to ${created.className} Class Platform! All students can now watch it.`
      });
      if (window.showGBSOpenNotice) {
        window.showGBSOpenNotice(`Notice of Work Done: Video "${created.title}" Uploaded & Published Successfully!`, "success", "Work Done Confirmation");
      }
      setTimeout(() => scrollToRef(theaterSectionRef), 200);
    } catch (err) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to publish recorded topic video to the server. Please try again.";
      setStatusMessage({ type: "error", text: `⚠️ Publish Failed: ${errMsg}` });
      if (window.showGBSOpenNotice) {
        window.showGBSOpenNotice(errMsg, "error", "Video Publish Error");
      }
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handlePublishTopicVideo = async (e) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setStatusMessage({ type: "error", text: "Please enter the Topic Title to be taught." });
      return;
    }

    if (uploadMethod === "FILE" && !selectedVideoFile && !videoDataUrl) {
      setStatusMessage({
        type: "error",
        text: "Please click 'Choose Video File from Device' to select a video (MP4, WebM, MOV) before clicking Publish."
      });
      return;
    }

    if (uploadMethod === "RECORD" && !videoDataUrl) {
      setStatusMessage({
        type: "error",
        text: "Please record a topic video first (or pick one from your Saved Recordings Vault) before publishing."
      });
      return;
    }

    if (uploadMethod === "URL") {
      const trimmedUrl = customVideoUrl.trim();
      if (!trimmedUrl || !/^https?:\/\/.+/i.test(trimmedUrl)) {
        setStatusMessage({
          type: "error",
          text: "Please enter a valid video stream URL starting with https:// or http://."
        });
        return;
      }
    }

    setUploading(true);
    setUploadProgress(5);
    setStatusMessage({
      type: "info",
      text: "⏳ Uploading Video to GBS Class Video Server..."
    });

    try {
      let storedFileName = null;
      let uploadedMime = null;
      let uploadedBytes = null;
      let finalVideoUrl = "";

      if (uploadMethod === "FILE" && selectedVideoFile) {
        const binRes = await apiClient.post("/topic-videos/upload-binary", selectedVideoFile, {
          headers: {
            "Content-Type": selectedVideoFile.type || "application/octet-stream",
            "X-Video-Filename": encodeURIComponent(selectedVideoFile.name || "teacher_video.mp4"),
            "X-Video-Mimetype": selectedVideoFile.type || "video/mp4"
          },
          timeout: 180000,
          onUploadProgress: (progressEv) => {
            if (progressEv && progressEv.total > 0) {
              const pct = Math.min(92, Math.round((progressEv.loaded / progressEv.total) * 90));
              setUploadProgress(pct);
            }
          }
        });
        const binData = binRes?.data?.data;
        if (!binData?.storedFileName) {
          throw new Error("Server did not confirm video file storage.");
        }
        storedFileName = binData.storedFileName;
        uploadedMime = binData.mimeType || selectedVideoFile.type || "video/mp4";
        uploadedBytes = binData.fileSizeBytes || selectedVideoFile.size;
        setUploadProgress(95);
      } else if (uploadMethod === "URL") {
        finalVideoUrl = customVideoUrl.trim();
        setUploadProgress(60);
      } else {
        finalVideoUrl = videoDataUrl;
        setUploadProgress(60);
      }

      const newVideoPayload = {
        title: cleanTitle,
        subject: subject.trim() || "General Subject",
        className: className.trim() || defaultClassName || "All Classes",
        teacherName: userFullName,
        teacherEmail: currentUser?.email || "teacher@gbs.com",
        absenceNote: absenceNote.trim(),
        videoUrl: finalVideoUrl,
        storedFileName,
        mimeType: uploadedMime,
        fileSizeBytes: uploadedBytes,
        videoSourceType: uploadMethod === "RECORD" ? "LIVE_RECORDING" : uploadMethod === "URL" ? "STREAM_URL" : "UPLOADED_FILE",
        fileName: videoFileName || `${cleanTitle.replace(/\s+/g, "_")}.mp4`,
        durationLabel: durationLabel || (videoFileSizeLabel ? `Uploaded (${videoFileSizeLabel})` : "Video Lesson")
      };

      const res = await apiClient.post("/topic-videos", newVideoPayload, { timeout: 90000 });
      const created = res?.data?.data?.video;
      if (!created) {
        throw new Error("Server did not confirm topic video publication.");
      }

      setUploadProgress(100);
      const updated = [created, ...videos.filter((v) => v.id !== created.id)];
      setVideos(updated);
      setSelectedVideo(created);
      persistVideosMetadataSafely(updated);
      window.dispatchEvent(new CustomEvent("gbs_topic_videos_updated", { detail: created }));
      window.dispatchEvent(new Event("storage"));

      handleResetUploadForm();
      setStatusMessage({
        type: "success",
        text: `✅ Notice of Work Done: Topic Video "${created.title}" Uploaded & Published Successfully to ${created.className} Class Platform! All students can now watch it.`
      });
      if (window.showGBSOpenNotice) {
        window.showGBSOpenNotice(`Notice of Work Done: Video "${created.title}" Published Successfully!`, "success", "Work Done Confirmation");
      }
      setTimeout(() => scrollToRef(theaterSectionRef), 200);
    } catch (err) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Video upload failed. Please check your connection and try again.";
      setStatusMessage({ type: "error", text: `⚠️ Video Upload Error: ${errMsg}` });
      if (window.showGBSOpenNotice) {
        window.showGBSOpenNotice(errMsg, "error", "Video Upload Failed");
      }
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleMarkWatchedAndComment = async (e) => {
    if (e) e.preventDefault();
    if (!selectedVideo) return;
    setSubmittingWatch(true);

    const studentLabel = `${userFullName} (${defaultClassName})`;
    const commentClean = studentCommentText.trim();

    try {
      const res = await apiClient.post(`/topic-videos/${selectedVideo.id}/watch`, {
        studentName: studentLabel,
        comment: commentClean
      });
      const updatedVid = res.data?.data?.video;
      if (updatedVid) {
        const updatedList = videos.map((v) => (v.id === updatedVid.id ? updatedVid : v));
        setVideos(updatedList);
        setSelectedVideo(updatedVid);
        persistVideosMetadataSafely(updatedList);
        window.dispatchEvent(new Event("gbs_topic_videos_updated"));
      }
      setStudentCommentText("");
      setStatusMessage({
        type: "success",
        text: commentClean
          ? `✓ Topic video marked as watched and your question/feedback was sent to ${selectedVideo.teacherName}!`
          : `✓ Topic video "${selectedVideo.title}" marked as watched!`
      });
    } catch (err) {
      // Built-in demo fallback videos (VID-TOPIC-1001/1002) may only exist client-side until seeded
      if (String(selectedVideo.id || "").startsWith("VID-TOPIC-")) {
        const existingWatched = formatWatchedByList(selectedVideo.watchedBy);
        const updatedVid = {
          ...selectedVideo,
          viewsCount: (selectedVideo.viewsCount || 0) + 1,
          watchedBy: Array.from(new Set([...existingWatched, studentLabel])),
          studentComments: commentClean
            ? [
              {
                id: `CMT-${Date.now()}`,
                studentName: userFullName,
                comment: commentClean,
                createdAt: new Date().toISOString()
              },
              ...(selectedVideo.studentComments || [])
            ]
            : selectedVideo.studentComments || []
        };
        const updatedList = videos.map((v) => (v.id === updatedVid.id ? updatedVid : v));
        setVideos(updatedList);
        setSelectedVideo(updatedVid);
        persistVideosMetadataSafely(updatedList);
        setStudentCommentText("");
        setStatusMessage({
          type: "success",
          text: commentClean
            ? `✓ Note recorded on "${selectedVideo.title}".`
            : `✓ Topic video "${selectedVideo.title}" marked as watched.`
        });
      } else {
        setStatusMessage({
          type: "error",
          text: err?.response?.data?.message || "Failed to record watch/feedback on the server."
        });
      }
    } finally {
      setSubmittingWatch(false);
    }
  };

  const handleDeleteVideo = async (videoId) => {
    try {
      if (!String(videoId || "").startsWith("VID-TOPIC-")) {
        await apiClient.delete(`/topic-videos/${videoId}`);
      }
      const updated = videos.filter((v) => v.id !== videoId);
      setVideos(updated);
      persistVideosMetadataSafely(updated);
      if (selectedVideo?.id === videoId) {
        setSelectedVideo(updated[0] || null);
      }
      setStatusMessage({ type: "success", text: "✅ Topic video removed from class platform." });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err?.response?.data?.message || "Failed to delete topic video from the server."
      });
    }
  };

  const handlePlaybackSpeed = (rate) => {
    setPlaybackRate(rate);
    if (mainPlayerRef.current) {
      mainPlayerRef.current.playbackRate = rate;
    }
  };

  const uniqueClassOptions = Array.from(
    new Set(videos.map((v) => String(v.className || "").trim()).filter(Boolean))
  );

  const filteredVideos = videos.filter((v) => {
    const matchesClass =
      filterClass === "ALL" ||
      (v.className && v.className.toLowerCase().includes(filterClass.toLowerCase())) ||
      (v.subject && v.subject.toLowerCase().includes(filterClass.toLowerCase()));
    const matchesQuery =
      !searchQuery.trim() ||
      (v.title && v.title.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (v.subject && v.subject.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (v.teacherName && v.teacherName.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesClass && matchesQuery;
  });

  const watchedByNames = formatWatchedByList(selectedVideo?.watchedBy);

  return (
    <div
      ref={topAnchorRef}
      data-testid="class-topic-video-platform"
      style={{
        background: "#FFFFFF",
        border: "2px solid #4A0404",
        borderRadius: "16px",
        padding: "20px",
        marginBottom: "24px",
        color: "#111827",
        boxShadow: "0 10px 30px rgba(41, 2, 2, 0.12)",
        fontFamily: "'Times New Roman', Times, Georgia, serif"
      }}
    >
      {/* TOP NAVIGATION, BACK & QUICK-SCROLL HEADER BAR */}
      <div
        style={{
          background: "linear-gradient(135deg, #4A0404 0%, #2D0303 100%)",
          borderBottom: "3px solid #D4AF37",
          borderRadius: "12px",
          padding: "16px 18px",
          marginBottom: "18px",
          color: "#FFFFFF"
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
            marginBottom: "12px",
            paddingBottom: "12px",
            borderBottom: "1px solid rgba(212, 175, 55, 0.35)"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <RouterAwareTopicBackButton
              onBack={onBack}
              label="Back"
              variant="gold"
              testId="topic-video-back-btn"
            />
            <span
              style={{
                background: "rgba(212, 175, 55, 0.18)",
                border: "1px solid #D4AF37",
                color: "#FEF3C7",
                fontWeight: 800,
                fontSize: "0.78rem",
                padding: "5px 12px",
                borderRadius: "999px",
                letterSpacing: "0.05em"
              }}
            >
              🎬 CLASS TOPIC VIDEO PLATFORM • {videos.length} VIDEO{videos.length === 1 ? "" : "S"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {isTeacher && (
              <button
                type="button"
                data-testid="topic-video-scroll-upload-btn"
                onClick={() => scrollToRef(uploadStudioRef)}
                style={{
                  background: "rgba(255, 255, 255, 0.14)",
                  color: "#FFFFFF",
                  border: "1.5px solid #D4AF37",
                  borderRadius: "9px",
                  padding: "8px 13px",
                  fontWeight: 800,
                  fontSize: "0.84rem",
                  cursor: "pointer"
                }}
              >
                📤 Upload Studio
              </button>
            )}
            <button
              type="button"
              data-testid="topic-video-scroll-library-btn"
              onClick={() => scrollToRef(theaterSectionRef)}
              style={{
                background: "rgba(255, 255, 255, 0.14)",
                color: "#FFFFFF",
                border: "1.5px solid #D4AF37",
                borderRadius: "9px",
                padding: "8px 13px",
                fontWeight: 800,
                fontSize: "0.84rem",
                cursor: "pointer"
              }}
            >
              ⬇️ Published Videos ({videos.length})
            </button>
            <button
              type="button"
              data-testid="topic-video-scroll-bottom-btn"
              onClick={() => scrollToRef(bottomAnchorRef)}
              style={{
                background: "rgba(255, 255, 255, 0.14)",
                color: "#FFFFFF",
                border: "1px solid rgba(255,255,255,0.4)",
                borderRadius: "9px",
                padding: "8px 12px",
                fontWeight: 800,
                fontSize: "0.84rem",
                cursor: "pointer"
              }}
            >
              ↓ Bottom
            </button>
          </div>
        </div>

        <h2 style={{ margin: "0 0 4px", fontSize: "1.35rem", fontWeight: 900, color: "#FFFFFF" }}>
          {isTeacher
            ? "📹 Upload, Record & Publish Class Topic Videos"
            : "🎬 Watch Teacher Topic Introduction Videos"}
        </h2>
        <p style={{ margin: 0, fontSize: "0.92rem", color: "#F8FAFC", lineHeight: 1.5 }}>
          {isTeacher
            ? "Upload a lesson video file (up to 80 MB), record a live lesson directly, or share a video stream link so your students can play, watch, and study the topic smoothly."
            : "Play and watch topic videos published by your teachers, adjust playback speed, and send your questions or study confirmation back to your teacher."}
        </p>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div
          data-testid="topic-video-status-banner"
          style={{
            padding: "12px 16px",
            borderRadius: "10px",
            marginBottom: "18px",
            background:
              statusMessage.type === "error"
                ? "#FEF2F2"
                : statusMessage.type === "info"
                  ? "#EFF6FF"
                  : "#ECFDF5",
            border:
              statusMessage.type === "error"
                ? "2px solid #DC2626"
                : statusMessage.type === "info"
                  ? "2px solid #2563EB"
                  : "2px solid #059669",
            color:
              statusMessage.type === "error"
                ? "#991B1B"
                : statusMessage.type === "info"
                  ? "#1E40AF"
                  : "#065F46",
            fontSize: "0.94rem",
            fontWeight: 800,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px"
          }}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            style={{
              background: "transparent",
              border: "none",
              color: "inherit",
              cursor: "pointer",
              fontSize: "1.1rem",
              fontWeight: 900
            }}
            aria-label="Dismiss status message"
          >
            ✕
          </button>
        </div>
      )}

      {/* TEACHER UPLOAD & RECORD STUDIO */}
      {isTeacher && (
        <form
          ref={uploadStudioRef}
          onSubmit={handlePublishTopicVideo}
          data-testid="teacher-video-upload-form"
          style={{
            background: "#F8FAFC",
            border: "2px solid #4A0404",
            borderRadius: "14px",
            padding: "18px",
            marginBottom: "24px"
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              marginBottom: "16px",
              paddingBottom: "12px",
              borderBottom: "2px solid #E2E8F0"
            }}
          >
            <h3 style={{ margin: 0, fontSize: "1.15rem", color: "#4A0404", fontWeight: 900 }}>
              📤 Publish New Topic Video onto Class Platform
            </h3>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {[
                { id: "FILE", label: "📁 Upload Video File" },
                { id: "RECORD", label: "🎥 Record Topic Live" },
                { id: "URL", label: "🔗 Video Stream Link" }
              ].map((tab) => {
                const active = uploadMethod === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`video-method-${tab.id.toLowerCase()}`}
                    onClick={() => {
                      stopCameraStream();
                      setIsRecording(false);
                      setUploadMethod(tab.id);
                    }}
                    style={{
                      padding: "9px 15px",
                      borderRadius: "9px",
                      cursor: "pointer",
                      fontWeight: 800,
                      fontSize: "0.88rem",
                      border: active ? "2px solid #D4AF37" : "1.5px solid #CBD5E1",
                      background: active ? "#4A0404" : "#FFFFFF",
                      color: active ? "#FFFFFF" : "#111827"
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "12px",
              marginBottom: "14px"
            }}
          >
            <div>
              <label style={{ display: "block", fontSize: "0.88rem", color: "#111827", fontWeight: 800, marginBottom: "5px" }}>
                Topic Title to Teach / Introduce *
              </label>
              <input
                type="text"
                required
                data-testid="topic-video-title-input"
                placeholder="e.g. Introduction to Newton's Laws of Motion"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #94A3B8",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontSize: "0.94rem",
                  boxSizing: "border-box"
                }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.88rem", color: "#111827", fontWeight: 800, marginBottom: "5px" }}>
                Subject / Academic Course *
              </label>
              <input
                type="text"
                required
                data-testid="topic-video-subject-input"
                placeholder="e.g. Core Mathematics / Integrated Science"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #94A3B8",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontSize: "0.94rem",
                  boxSizing: "border-box"
                }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.88rem", color: "#111827", fontWeight: 800, marginBottom: "5px" }}>
                Target Class / Cohort *
              </label>
              <select
                data-testid="topic-video-class-select"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #4A0404",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontWeight: 700,
                  fontSize: "0.94rem",
                  boxSizing: "border-box"
                }}
              >
                <option value="All Classes">All Classes (General Topic Broadcast)</option>
                <option value="Primary 4 - Primary 6">Upper Primary (Primary 4 - 6)</option>
                <option value="JHS 1 (Grade 7)">JHS 1 (Grade 7)</option>
                <option value="JHS 2 (Grade 8)">JHS 2 (Grade 8)</option>
                <option value="JHS 3 / SHS 1">JHS 3 / SHS 1</option>
                <option value="SHS 1 Science & General Arts">SHS 1 Science &amp; General Arts</option>
                <option value="SHS 2 Science">SHS 2 Science</option>
                <option value="SHS 3 WASSCE Candidates">SHS 3 WASSCE Candidates</option>
                <option value="University Level 100 - 400">University Undergraduate Cohort</option>
              </select>
            </div>
          </div>

          {/* VIDEO SOURCE AREA: FILE UPLOAD */}
          {uploadMethod === "FILE" && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const dropped = e.dataTransfer?.files?.[0];
                if (dropped) attachSelectedVideoFile(dropped);
              }}
              style={{
                padding: "16px",
                borderRadius: "12px",
                border: isDragOver ? "2.5px solid #047857" : "2px dashed #4A0404",
                background: isDragOver ? "#ECFDF5" : "#FFFFFF",
                marginBottom: "14px"
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/*"
                data-testid="topic-video-file-input"
                onChange={handleVideoFileChange}
                style={{ display: "none" }}
              />

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "12px"
                }}
              >
                <div>
                  <div style={{ fontSize: "0.96rem", color: "#4A0404", fontWeight: 900 }}>
                    📁 Select Video File from Your Device (MP4, WebM, MOV, MKV — up to 80 MB)
                  </div>
                  <div style={{ fontSize: "0.84rem", color: "#475569", marginTop: "2px" }}>
                    Click the button on the right or drag &amp; drop your recorded lesson video here.
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid="choose-topic-video-file-btn"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      background: "linear-gradient(135deg, #4A0404, #751212)",
                      color: "#FFFFFF",
                      border: "2px solid #D4AF37",
                      borderRadius: "10px",
                      padding: "10px 18px",
                      fontWeight: 900,
                      fontSize: "0.9rem",
                      cursor: "pointer"
                    }}
                  >
                    📁 {videoFileName ? "Change Video File" : "Choose Video File from Device"}
                  </button>

                  {videoFileName && (
                    <button
                      type="button"
                      data-testid="clear-selected-video-btn"
                      onClick={handleClearSelectedVideo}
                      style={{
                        background: "#FEF2F2",
                        color: "#991B1B",
                        border: "1.5px solid #DC2626",
                        borderRadius: "10px",
                        padding: "10px 14px",
                        fontWeight: 800,
                        fontSize: "0.86rem",
                        cursor: "pointer"
                      }}
                    >
                      ✕ Remove Video
                    </button>
                  )}
                </div>
              </div>

              {videoFileName && (
                <div
                  style={{
                    marginTop: "12px",
                    padding: "12px",
                    borderRadius: "10px",
                    background: "#ECFDF5",
                    border: "1.5px solid #059669"
                  }}
                >
                  <div style={{ fontSize: "0.9rem", color: "#065F46", fontWeight: 800, marginBottom: localPreviewUrl ? "10px" : 0 }}>
                    ✓ Selected Video Ready to Publish: <strong>{videoFileName}</strong> ({videoFileSizeLabel || durationLabel})
                  </div>
                  {localPreviewUrl && (
                    <div style={{ borderRadius: "10px", overflow: "hidden", background: "#000000", border: "1px solid #059669" }}>
                      <video
                        src={localPreviewUrl}
                        controls
                        playsInline
                        style={{ width: "100%", maxHeight: "260px", display: "block" }}
                      />
                    </div>
                  )}
                </div>
              )}

              {uploading && uploadProgress > 0 && (
                <div style={{ marginTop: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem", fontWeight: 800, color: "#4A0404", marginBottom: "4px" }}>
                    <span>Uploading video to GBS Class Server...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div style={{ width: "100%", height: "10px", background: "#E2E8F0", borderRadius: "999px", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${uploadProgress}%`,
                        height: "100%",
                        background: "linear-gradient(90deg, #4A0404, #D4AF37, #059669)",
                        transition: "width 0.2s ease"
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIDEO SOURCE AREA: LIVE WEBCAM RECORDING */}
          {uploadMethod === "RECORD" && (
            <div
              style={{
                padding: "16px",
                borderRadius: "12px",
                border: "2px solid #DC2626",
                background: "#FFFFFF",
                marginBottom: "14px"
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginBottom: "10px"
                }}
              >
                <div>
                  <strong style={{ color: "#991B1B", fontSize: "0.96rem" }}>🎥 Live Teacher Topic Video Recorder</strong>
                  <div style={{ fontSize: "0.84rem", color: "#475569" }}>
                    Record yourself introducing the topic right from your camera &amp; microphone for students to watch.
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {!isRecording ? (
                    <button
                      type="button"
                      data-testid="start-topic-record-btn"
                      onClick={handleStartRecording}
                      style={{
                        background: "linear-gradient(135deg, #DC2626, #991B1B)",
                        color: "#FFFFFF",
                        border: "none",
                        padding: "10px 18px",
                        borderRadius: "9px",
                        fontWeight: 900,
                        fontSize: "0.88rem",
                        cursor: "pointer"
                      }}
                    >
                      ⏺️ Start Recording Topic Video
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="stop-topic-record-btn"
                      onClick={handleStopRecording}
                      style={{
                        background: "#D4AF37",
                        color: "#111827",
                        border: "2px solid #4A0404",
                        padding: "10px 18px",
                        borderRadius: "9px",
                        fontWeight: 900,
                        fontSize: "0.88rem",
                        cursor: "pointer"
                      }}
                    >
                      ⏹️ Stop &amp; Save Recording ({recordingSeconds}s)
                    </button>
                  )}
                </div>
              </div>

              <video
                ref={liveCamVideoRef}
                muted
                playsInline
                style={{
                  width: "100%",
                  maxHeight: "240px",
                  background: "#000000",
                  borderRadius: "10px",
                  display: isRecording ? "block" : "none",
                  marginBottom: "10px"
                }}
              />

              {videoDataUrl && !isRecording && (
                <div
                  style={{
                    background: "#ECFDF5",
                    border: "1.5px solid #059669",
                    borderRadius: "10px",
                    padding: "12px",
                    marginTop: "8px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px"
                  }}
                >
                  <div>
                    <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#065F46" }}>
                      💾 Recording Saved: {videoFileName} ({durationLabel})
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "#334155" }}>
                      Review your saved recording and grant permission to publish it to the Class Platform.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingPermissionRecording(
                        savedRecordings[0] || {
                          id: `REC-DRAFT-${Date.now()}`,
                          title: title.trim() || `${subject} Recorded Lesson`,
                          subject,
                          className,
                          absenceNote,
                          videoUrl: videoDataUrl,
                          fileName: videoFileName,
                          durationLabel
                        }
                      )
                    }
                    style={{
                      background: "linear-gradient(135deg, #059669, #047857)",
                      color: "#FFFFFF",
                      border: "none",
                      borderRadius: "8px",
                      padding: "9px 15px",
                      fontSize: "0.86rem",
                      fontWeight: 900,
                      cursor: "pointer"
                    }}
                  >
                    🔒 Review &amp; Publish Recording
                  </button>
                </div>
              )}

              {savedRecordings.length > 0 && (
                <div style={{ marginTop: "14px", borderTop: "1.5px solid #E2E8F0", paddingTop: "12px" }}>
                  <div style={{ fontSize: "0.88rem", fontWeight: 900, color: "#4A0404", marginBottom: "8px" }}>
                    🗄️ Teacher&apos;s Saved Recordings Vault ({savedRecordings.length} Saved — Scrollable):
                  </div>
                  <div
                    data-gbs-scroll-id="teacher-saved-recordings-vault"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      maxHeight: "220px",
                      overflowY: "auto",
                      paddingRight: "4px"
                    }}
                  >
                    {savedRecordings.map((rec) => (
                      <div
                        key={rec.id}
                        style={{
                          background: "#F8FAFC",
                          border: "1.5px solid #CBD5E1",
                          borderRadius: "9px",
                          padding: "10px 12px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "8px"
                        }}
                      >
                        <div>
                          <strong style={{ color: "#111827", fontSize: "0.9rem" }}>{rec.title}</strong>
                          <div style={{ fontSize: "0.8rem", color: "#475569" }}>
                            {rec.subject} • {rec.className} • {rec.durationLabel} •{" "}
                            <span style={{ color: rec.status === "PUBLISHED_WITH_PERMISSION" ? "#047857" : "#92400E", fontWeight: 800 }}>
                              {rec.status === "PUBLISHED_WITH_PERMISSION" ? "✓ Published" : "🔒 Saved (Ready to Publish)"}
                            </span>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => setPendingPermissionRecording(rec)}
                            style={{
                              background: "#047857",
                              color: "#FFFFFF",
                              border: "none",
                              borderRadius: "7px",
                              padding: "7px 12px",
                              fontSize: "0.82rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            🚀 Review &amp; Publish
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSavedRecording(rec)}
                            style={{
                              background: "#FFFFFF",
                              color: "#0369A1",
                              border: "1.5px solid #0369A1",
                              borderRadius: "7px",
                              padding: "7px 11px",
                              fontSize: "0.82rem",
                              fontWeight: 800,
                              cursor: "pointer"
                            }}
                          >
                            📥 Download
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIDEO SOURCE AREA: DIRECT STREAM URL */}
          {uploadMethod === "URL" && (
            <div style={{ marginBottom: "14px" }}>
              <label style={{ display: "block", fontSize: "0.88rem", color: "#111827", fontWeight: 800, marginBottom: "5px" }}>
                🔗 Direct Topic Video URL (MP4 / WebM Stream) *
              </label>
              <input
                type="url"
                required={uploadMethod === "URL"}
                data-testid="topic-video-url-input"
                placeholder="https://example.com/teacher-topic-lesson.mp4"
                value={customVideoUrl}
                onChange={(e) => setCustomVideoUrl(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1.5px solid #94A3B8",
                  background: "#FFFFFF",
                  color: "#111827",
                  fontSize: "0.94rem",
                  boxSizing: "border-box"
                }}
              />
            </div>
          )}

          <div style={{ marginBottom: "16px" }}>
            <label style={{ display: "block", fontSize: "0.88rem", color: "#111827", fontWeight: 800, marginBottom: "5px" }}>
              Teacher&apos;s Topic Introduction &amp; Study Instructions for Students *
            </label>
            <textarea
              rows={3}
              required
              data-testid="topic-video-note-input"
              value={absenceNote}
              onChange={(e) => setAbsenceNote(e.target.value)}
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1.5px solid #94A3B8",
                background: "#FFFFFF",
                color: "#111827",
                fontSize: "0.92rem",
                boxSizing: "border-box"
              }}
            />
          </div>

          {/* CLEAR ACTION BUTTONS BAR: BACK | RESET | PUBLISH VIDEO */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              paddingTop: "14px",
              borderTop: "2px solid #E2E8F0"
            }}
          >
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <RouterAwareTopicBackButton
                onBack={onBack}
                label="Back"
                variant="outline"
                testId="topic-video-form-back-btn"
              />
              <button
                type="button"
                data-testid="reset-topic-video-form-btn"
                disabled={uploading}
                onClick={handleResetUploadForm}
                style={{
                  background: "#FFFFFF",
                  color: "#334155",
                  border: "1.5px solid #94A3B8",
                  padding: "10px 16px",
                  borderRadius: "10px",
                  fontWeight: 800,
                  fontSize: "0.9rem",
                  cursor: uploading ? "not-allowed" : "pointer",
                  minHeight: "42px"
                }}
              >
                ↺ Clear / Reset Form
              </button>
            </div>

            <button
              type="submit"
              data-testid="publish-topic-video-btn"
              disabled={uploading}
              style={{
                background: uploading
                  ? "#64748B"
                  : "linear-gradient(135deg, #059669, #047857)",
                color: "#FFFFFF",
                border: "2px solid #D4AF37",
                padding: "12px 26px",
                borderRadius: "10px",
                fontWeight: 900,
                fontSize: "0.98rem",
                cursor: uploading ? "wait" : "pointer",
                minHeight: "46px",
                boxShadow: "0 6px 20px rgba(4, 120, 87, 0.35)"
              }}
            >
              {uploading
                ? `⏳ Uploading & Publishing (${uploadProgress}%)...`
                : "🚀 Publish Video to Class Platform"}
            </button>
          </div>
        </form>
      )}

      {/* MAIN VIDEO PLAYER THEATER & SCROLLABLE CLASS PLAYLIST */}
      <div
        ref={theaterSectionRef}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "20px"
        }}
      >
        {/* Left / Main Column: Active Topic Video Player */}
        {selectedVideo ? (
          <div
            style={{
              background: "#FFFFFF",
              border: "2px solid #4A0404",
              borderRadius: "14px",
              padding: "16px",
              boxShadow: "0 4px 14px rgba(0, 0, 0, 0.06)"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
              <span
                style={{
                  background: "#4A0404",
                  color: "#FEF3C7",
                  padding: "4px 11px",
                  borderRadius: "7px",
                  fontSize: "0.82rem",
                  fontWeight: 800
                }}
              >
                📚 {selectedVideo.subject} • {selectedVideo.className}
              </span>
              <span style={{ fontSize: "0.84rem", color: "#047857", fontWeight: 800 }}>
                👁️ {selectedVideo.viewsCount || 0} Class Views • {watchedByNames.length} Students Watched
              </span>
            </div>

            <h3 style={{ margin: "0 0 12px", fontSize: "1.18rem", color: "#4A0404", fontWeight: 900 }}>
              ▶️ {selectedVideo.title}
            </h3>

            {/* HTML5 Video Player */}
            <div style={{ borderRadius: "12px", overflow: "hidden", background: "#000000", border: "2px solid #4A0404", marginBottom: "12px" }}>
              <video
                ref={mainPlayerRef}
                key={selectedVideo.id + ":" + selectedVideo.videoUrl}
                src={resolvePlayableVideoUrl(selectedVideo.videoUrl)}
                controls
                playsInline
                preload="metadata"
                style={{ width: "100%", maxHeight: "360px", display: "block" }}
              />
            </div>

            {/* Playback Speed & Teacher Info Bar */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "12px",
                padding: "10px 12px",
                background: "#F8FAFC",
                border: "1px solid #CBD5E1",
                borderRadius: "9px"
              }}
            >
              <div style={{ fontSize: "0.88rem", color: "#111827" }}>
                👨‍🏫 Uploaded by: <strong style={{ color: "#4A0404" }}>{selectedVideo.teacherName}</strong>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.82rem", color: "#475569", fontWeight: 700 }}>Speed:</span>
                {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => handlePlaybackSpeed(spd)}
                    style={{
                      padding: "4px 9px",
                      borderRadius: "6px",
                      border: playbackRate === spd ? "1.5px solid #D4AF37" : "1px solid #CBD5E1",
                      background: playbackRate === spd ? "#4A0404" : "#FFFFFF",
                      color: playbackRate === spd ? "#FFFFFF" : "#111827",
                      fontSize: "0.8rem",
                      fontWeight: 800,
                      cursor: "pointer"
                    }}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Teacher Absence / Topic Study Note */}
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "#FEF9E7",
                border: "1.5px solid #D4AF37",
                marginBottom: "14px"
              }}
            >
              <div style={{ fontSize: "0.86rem", fontWeight: 900, color: "#4A0404", marginBottom: "4px" }}>
                📝 Teacher&apos;s Topic Introduction &amp; Class Study Guidance:
              </div>
              <div style={{ fontSize: "0.92rem", color: "#111827", lineHeight: 1.55 }}>
                {selectedVideo.absenceNote}
              </div>
            </div>

            {/* Student / Teacher Feedback & Watch Form */}
            <form onSubmit={handleMarkWatchedAndComment} style={{ marginTop: "10px" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  placeholder={
                    isTeacher
                      ? "Add a follow-up teacher note or clarification for students..."
                      : "Ask a question or write what you learned from this topic video..."
                  }
                  value={studentCommentText}
                  onChange={(e) => setStudentCommentText(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: "200px",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "1.5px solid #94A3B8",
                    background: "#FFFFFF",
                    color: "#111827",
                    fontSize: "0.9rem"
                  }}
                />
                <button
                  type="submit"
                  disabled={submittingWatch}
                  style={{
                    background: "linear-gradient(135deg, #4A0404, #751212)",
                    color: "#FFFFFF",
                    border: "1.5px solid #D4AF37",
                    padding: "10px 16px",
                    borderRadius: "8px",
                    fontWeight: 800,
                    fontSize: "0.88rem",
                    cursor: submittingWatch ? "wait" : "pointer"
                  }}
                >
                  {isTeacher ? "💬 Post Teacher Note" : "✅ Mark Watched & Send Feedback"}
                </button>
              </div>
            </form>

            {/* Student Watch List & Comments */}
            {(watchedByNames.length > 0 || (selectedVideo.studentComments && selectedVideo.studentComments.length > 0)) && (
              <div style={{ marginTop: "14px", borderTop: "1.5px solid #E2E8F0", paddingTop: "10px" }}>
                {watchedByNames.length > 0 && (
                  <div style={{ fontSize: "0.84rem", color: "#047857", fontWeight: 700, marginBottom: "8px" }}>
                    <strong>✓ Watched by Students:</strong> {watchedByNames.join(", ")}
                  </div>
                )}
                {selectedVideo.studentComments && selectedVideo.studentComments.length > 0 && (
                  <div
                    data-gbs-scroll-id="topic-video-comments-list"
                    style={{ maxHeight: "160px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px", paddingRight: "4px" }}
                  >
                    {selectedVideo.studentComments.map((cmt) => (
                      <div
                        key={cmt.id}
                        style={{
                          padding: "8px 10px",
                          borderRadius: "8px",
                          background: "#F8FAFC",
                          border: "1px solid #CBD5E1",
                          fontSize: "0.86rem",
                          color: "#111827"
                        }}
                      >
                        <strong style={{ color: "#4A0404" }}>{cmt.studentName}:</strong>{" "}
                        <span>{cmt.comment}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div style={{ padding: "2rem", textAlign: "center", background: "#F8FAFC", border: "1.5px dashed #94A3B8", borderRadius: "14px", color: "#475569" }}>
            No topic videos published yet. Use the Upload Studio above to publish your first class video.
          </div>
        )}

        {/* Right Column: Scrollable Class Topic Video Playlist */}
        <div
          style={{
            background: "#F8FAFC",
            border: "2px solid #CBD5E1",
            borderRadius: "14px",
            padding: "16px",
            display: "flex",
            flexDirection: "column"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
            <h4 style={{ margin: 0, fontSize: "1.05rem", color: "#4A0404", fontWeight: 900 }}>
              🎞️ Published Topic Videos ({filteredVideos.length})
            </h4>
            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                onClick={() => playlistScrollRef.current?.scrollBy({ top: -220, behavior: "smooth" })}
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #4A0404",
                  color: "#4A0404",
                  borderRadius: "6px",
                  padding: "4px 9px",
                  fontSize: "0.8rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
                aria-label="Scroll playlist up"
              >
                ▲ Up
              </button>
              <button
                type="button"
                onClick={() => playlistScrollRef.current?.scrollBy({ top: 220, behavior: "smooth" })}
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #4A0404",
                  color: "#4A0404",
                  borderRadius: "6px",
                  padding: "4px 9px",
                  fontSize: "0.8rem",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
                aria-label="Scroll playlist down"
              >
                ▼ Down
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
            <input
              type="search"
              placeholder="Search topic, subject, or teacher..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                flex: "1 1 160px",
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1.5px solid #94A3B8",
                background: "#FFFFFF",
                color: "#111827",
                fontSize: "0.86rem"
              }}
            />
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              aria-label="Filter videos by class"
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1.5px solid #94A3B8",
                background: "#FFFFFF",
                color: "#111827",
                fontSize: "0.86rem",
                fontWeight: 700
              }}
            >
              <option value="ALL">All Classes</option>
              {uniqueClassOptions.map((cls) => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          </div>

          <div
            ref={playlistScrollRef}
            data-gbs-scroll-id="topic-video-playlist"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              maxHeight: "560px",
              overflowY: "auto",
              paddingRight: "4px"
            }}
          >
            {filteredVideos.map((vid) => {
              const isSelected = selectedVideo?.id === vid.id;
              return (
                <div
                  key={vid.id}
                  onClick={() => setSelectedVideo(vid)}
                  style={{
                    padding: "12px",
                    borderRadius: "10px",
                    cursor: "pointer",
                    border: isSelected ? "2px solid #4A0404" : "1.5px solid #CBD5E1",
                    background: isSelected ? "#FEF9E7" : "#FFFFFF",
                    boxShadow: isSelected ? "0 4px 12px rgba(74, 4, 4, 0.14)" : "none"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
                    <span
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 800,
                        color: "#4A0404",
                        background: "#F9EEEE",
                        border: "1px solid #D4AF37",
                        padding: "2px 8px",
                        borderRadius: "5px"
                      }}
                    >
                      {vid.subject} • {vid.className}
                    </span>
                    <span style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 700 }}>{vid.durationLabel || "Video"}</span>
                  </div>

                  <div style={{ fontSize: "0.96rem", fontWeight: 900, color: "#111827", marginBottom: "4px" }}>
                    ▶️ {vid.title}
                  </div>

                  <div style={{ fontSize: "0.82rem", color: "#475569", marginBottom: "8px" }}>
                    👨‍🏫 {vid.teacherName} • 👁️ {vid.viewsCount || 0} views
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedVideo(vid);
                      }}
                      style={{
                        background: isSelected ? "#047857" : "#4A0404",
                        color: "#FFFFFF",
                        border: "none",
                        padding: "7px 13px",
                        borderRadius: "7px",
                        fontSize: "0.82rem",
                        fontWeight: 800,
                        cursor: "pointer"
                      }}
                    >
                      {isSelected ? "🔊 Now Playing" : "▶️ Play Video"}
                    </button>

                    {isTeacher && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleDeleteVideo(vid.id);
                        }}
                        style={{
                          background: "#FEF2F2",
                          color: "#991B1B",
                          border: "1px solid #DC2626",
                          padding: "6px 11px",
                          borderRadius: "7px",
                          fontSize: "0.8rem",
                          fontWeight: 800,
                          cursor: "pointer"
                        }}
                      >
                        🗑️ Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredVideos.length === 0 && (
              <div style={{ padding: "1.5rem", textAlign: "center", color: "#475569", fontSize: "0.9rem" }}>
                No matching topic videos found.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BOTTOM NAVIGATION & SCROLL-TO-TOP BAR */}
      <div
        ref={bottomAnchorRef}
        style={{
          marginTop: "20px",
          paddingTop: "14px",
          borderTop: "2px solid #E2E8F0",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px"
        }}
      >
        <RouterAwareTopicBackButton
          onBack={onBack}
          label="Back to Dashboard"
          variant="outline"
          testId="topic-video-bottom-back-btn"
        />

        <button
          type="button"
          data-testid="topic-video-scroll-top-btn"
          onClick={() => scrollToRef(topAnchorRef)}
          style={{
            background: "linear-gradient(135deg, #4A0404, #751212)",
            color: "#FFFFFF",
            border: "1.5px solid #D4AF37",
            borderRadius: "10px",
            padding: "10px 18px",
            fontWeight: 900,
            fontSize: "0.9rem",
            cursor: "pointer",
            minHeight: "42px"
          }}
        >
          ⬆️ Scroll Back to Top {isTeacher ? "(Upload Studio)" : ""}
        </button>
      </div>

      {/* SCROLLABLE TEACHER PERMISSION CONFIRMATION MODAL */}
      {pendingPermissionRecording && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Teacher Video Publishing Permission Confirmation"
          data-testid="topic-video-permission-modal"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(18, 4, 6, 0.86)",
            backdropFilter: "blur(6px)",
            zIndex: 99999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            overflowY: "auto"
          }}
        >
          <div
            style={{
              maxWidth: "660px",
              width: "100%",
              maxHeight: "90dvh",
              display: "flex",
              flexDirection: "column",
              background: "#FFFFFF",
              border: "2.5px solid #4A0404",
              borderRadius: "16px",
              overflow: "hidden",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.65)",
              color: "#111827"
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                background: "linear-gradient(135deg, #4A0404, #2D0303)",
                borderBottom: "3px solid #D4AF37",
                padding: "14px 18px",
                color: "#FFFFFF",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexShrink: 0
              }}
            >
              <div>
                <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "#F8D26E", textTransform: "uppercase" }}>
                  💾 RECORDING SAVED • TEACHER PERMISSION CONFIRMATION
                </div>
                <h3 style={{ margin: "4px 0 0", fontSize: "1.12rem", fontWeight: 900, color: "#FFFFFF" }}>
                  🔒 Review &amp; Publish Recorded Lesson Video
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingPermissionRecording(null)}
                style={{
                  background: "rgba(255,255,255,0.16)",
                  border: "1px solid #D4AF37",
                  color: "#FFFFFF",
                  borderRadius: "8px",
                  padding: "6px 12px",
                  cursor: "pointer",
                  fontWeight: 900
                }}
                aria-label="Close confirmation modal"
              >
                ✕ Back
              </button>
            </div>

            {/* Scrollable Modal Body */}
            <div style={{ padding: "16px 18px", overflowY: "auto", flex: "1 1 auto" }}>
              {pendingPermissionRecording.videoUrl && (
                <div style={{ marginBottom: "14px", borderRadius: "10px", overflow: "hidden", border: "1.5px solid #4A0404", background: "#000000" }}>
                  <video
                    src={resolvePlayableVideoUrl(pendingPermissionRecording.videoUrl)}
                    controls
                    playsInline
                    style={{ width: "100%", maxHeight: "240px", display: "block" }}
                  />
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <div style={{ gridColumn: "span 2" }}>
                  <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 800, color: "#4A0404", marginBottom: "4px" }}>
                    Lesson / Topic Title *
                  </label>
                  <input
                    type="text"
                    value={pendingPermissionRecording.title || ""}
                    onChange={(e) =>
                      setPendingPermissionRecording((prev) => ({ ...prev, title: e.target.value }))
                    }
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      border: "1.5px solid #94A3B8",
                      background: "#FFFFFF",
                      color: "#111827",
                      fontSize: "0.92rem",
                      boxSizing: "border-box"
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 800, color: "#111827", marginBottom: "4px" }}>
                    Subject
                  </label>
                  <input
                    type="text"
                    value={pendingPermissionRecording.subject || ""}
                    onChange={(e) =>
                      setPendingPermissionRecording((prev) => ({ ...prev, subject: e.target.value }))
                    }
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1.5px solid #94A3B8",
                      background: "#FFFFFF",
                      color: "#111827",
                      fontSize: "0.9rem",
                      boxSizing: "border-box"
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 800, color: "#111827", marginBottom: "4px" }}>
                    Target Class / Level
                  </label>
                  <input
                    type="text"
                    value={pendingPermissionRecording.className || ""}
                    onChange={(e) =>
                      setPendingPermissionRecording((prev) => ({ ...prev, className: e.target.value }))
                    }
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1.5px solid #94A3B8",
                      background: "#FFFFFF",
                      color: "#111827",
                      fontWeight: 700,
                      fontSize: "0.9rem",
                      boxSizing: "border-box"
                    }}
                  />
                </div>
              </div>

              <div
                style={{
                  background: "#FEF9E7",
                  border: "1.5px solid #D4AF37",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  fontSize: "0.88rem",
                  color: "#4A0404"
                }}
              >
                ⚠️ <strong>Teacher Authorization Check:</strong> Clicking{" "}
                <strong>&quot;Grant Permission &amp; Publish Video&quot;</strong> publishes this saved recording (
                {pendingPermissionRecording.durationLabel}) directly onto the{" "}
                <strong>{pendingPermissionRecording.className}</strong> Class Platform for students.
              </div>
            </div>

            {/* Always-Visible Modal Footer Bar */}
            <div
              style={{
                padding: "12px 18px",
                background: "#F8FAFC",
                borderTop: "2px solid #E2E8F0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                flexShrink: 0
              }}
            >
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setPendingPermissionRecording(null)}
                  style={{
                    background: "#FFFFFF",
                    color: "#4A0404",
                    border: "1.5px solid #4A0404",
                    borderRadius: "8px",
                    padding: "9px 14px",
                    fontSize: "0.86rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSavedRecording(pendingPermissionRecording)}
                  style={{
                    background: "#FFFFFF",
                    color: "#0369A1",
                    border: "1.5px solid #0369A1",
                    borderRadius: "8px",
                    padding: "9px 13px",
                    fontSize: "0.86rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  📥 Download
                </button>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => {
                    setPendingPermissionRecording(null);
                    setStatusMessage({
                      type: "success",
                      text: "💾 Recording kept safely in your Saved Recordings Vault without publishing yet."
                    });
                  }}
                  style={{
                    background: "#FFFFFF",
                    color: "#334155",
                    border: "1.5px solid #94A3B8",
                    borderRadius: "8px",
                    padding: "9px 13px",
                    fontSize: "0.84rem",
                    fontWeight: 800,
                    cursor: "pointer"
                  }}
                >
                  💾 Save to Vault Only
                </button>

                <button
                  type="button"
                  disabled={uploading}
                  data-testid="confirm-publish-recorded-video-btn"
                  onClick={() => handleGrantPermissionAndPublishRecording(pendingPermissionRecording)}
                  style={{
                    background: "linear-gradient(135deg, #059669, #047857)",
                    color: "#FFFFFF",
                    border: "2px solid #D4AF37",
                    borderRadius: "8px",
                    padding: "10px 18px",
                    fontSize: "0.88rem",
                    fontWeight: 900,
                    cursor: uploading ? "wait" : "pointer",
                    boxShadow: "0 4px 14px rgba(4, 120, 87, 0.35)"
                  }}
                >
                  {uploading ? "⏳ Publishing..." : "✅ Grant Permission & Publish Video"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
