// الحالة الافتراضية والتخزين المحلي
const DEFAULT_SETTINGS = {
  focus: 25,
  short: 5,
  long: 15,
  autoStart: false,
};

let settings = JSON.parse(localStorage.getItem("fp_settings")) || { ...DEFAULT_SETTINGS };
let stats = JSON.parse(localStorage.getItem("fp_stats")) || { sessions: 0, minutes: 0 };
let tasks = JSON.parse(localStorage.getItem("fp_tasks")) || [];
let selectedTaskId = localStorage.getItem("fp_selectedTask") || null;

let currentMode = "focus";
let cycleCount = 1;
let totalDuration = settings.focus * 60;
let remainingSeconds = totalDuration;
let timerInterval = null;
let currentFilter = "all";

// عناصر الواجهة
const timerDisplay = document.getElementById("timer-display");
const modeSubtitle = document.getElementById("mode-subtitle");
const cycleIndicator = document.getElementById("cycle-indicator");
const ringFill = document.getElementById("ring-fill");
const RING_CIRCUMFERENCE = 2 * Math.PI * 106; // ~666

const startBtn = document.getElementById("start-btn");
const pauseBtn = document.getElementById("pause-btn");
const resetBtn = document.getElementById("reset-btn");
const modeTabs = document.querySelectorAll(".mode-tab");

const statSessionsEl = document.getElementById("stat-sessions");
const statMinutesEl = document.getElementById("stat-minutes");
const statTasksEl = document.getElementById("stat-tasks");
const activeTaskDisplay = document.getElementById("active-task-display");

const taskForm = document.getElementById("task-form");
const taskTitleInput = document.getElementById("task-title");
const taskCategoryInput = document.getElementById("task-category");
const taskEstInput = document.getElementById("task-est");
const taskList = document.getElementById("task-list");
const filterBtns = document.querySelectorAll(".filter-btn");

const settingsModal = document.getElementById("settings-modal");
const settingsToggle = document.getElementById("settings-toggle");
const closeModalBtn = document.getElementById("close-modal");
const settingsForm = document.getElementById("settings-form");
const themeToggle = document.getElementById("theme-toggle");
const soundToggle = document.getElementById("sound-toggle");
const toastEl = document.getElementById("toast");

// إظهار إشعار سريع
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  setTimeout(() => toastEl.classList.remove("show"), 3200);
}

// تنبيه صوتي عند انتهاء الجلسة
function playAlertSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.value = 0.14;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.25);
    });
  } catch (e) {}
}

// مولد ضوضاء هادئة للتركيز (Ambient Brown/Pink Noise)
let audioCtx = null;
let noiseNode = null;
let isSoundOn = false;

soundToggle.addEventListener("click", () => {
  if (!isSoundOn) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const bufferSize = 2 * audioCtx.sampleRate;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const output = buffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 1.8;
    }
    noiseNode = audioCtx.createBufferSource();
    noiseNode.buffer = buffer;
    noiseNode.loop = true;

    const gainNode = audioCtx.createGain();
    gainNode.gain.value = 0.08;
    noiseNode.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    noiseNode.start();

    isSoundOn = true;
    soundToggle.textContent = "🔊 إيقاف الصوت";
    soundToggle.classList.add("active-sound");
    showToast("تم تشغيل صوت التركيز المحيطي");
  } else {
    if (noiseNode) noiseNode.stop();
    if (audioCtx) audioCtx.close();
    isSoundOn = false;
    soundToggle.textContent = "🔇 صوت التركيز";
    soundToggle.classList.remove("active-sound");
  }
});

// تحديث الحلقة والشاشة
function updateTimerUI() {
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  timerDisplay.textContent = formatted;
  document.title = `${formatted} | FocusPro`;

  const progress = (totalDuration - remainingSeconds) / totalDuration;
  const offset = RING_CIRCUMFERENCE * progress;
  ringFill.style.strokeDashoffset = offset;
}

function updateStatsUI() {
  statSessionsEl.textContent = stats.sessions;
  statMinutesEl.textContent = stats.minutes;
  statTasksEl.textContent = tasks.filter((t) => t.done).length;

  const activeTask = tasks.find((t) => t.id === selectedTaskId);
  activeTaskDisplay.textContent = activeTask ? activeTask.title : "لم تُحدد مهمة";
}

function switchMode(mode) {
  stopTimer();
  currentMode = mode;
  modeTabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.mode === mode));

  if (mode === "focus") {
    totalDuration = settings.focus * 60;
    modeSubtitle.textContent = "وقت التركيز العميق";
  } else if (mode === "short") {
    totalDuration = settings.short * 60;
    modeSubtitle.textContent = "استراحة قصيرة لتجديد النشاط";
  } else {
    totalDuration = settings.long * 60;
    modeSubtitle.textContent = "استراحة طويلة مستحقة";
  }

  remainingSeconds = totalDuration;
  updateTimerUI();
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  startBtn.disabled = false;
  pauseBtn.disabled = true;
}

function handleSessionComplete() {
  stopTimer();
  playAlertSound();

  if (currentMode === "focus") {
    stats.sessions += 1;
    stats.minutes += Number(settings.focus);
    localStorage.setItem("fp_stats", JSON.stringify(stats));

    if (selectedTaskId) {
      const task = tasks.find((t) => t.id === selectedTaskId);
      if (task) {
        task.completedPomodoros += 1;
        saveTasks();
        renderTasks();
      }
    }

    updateStatsUI();
    showToast("أحسنت! اكتملت جلسة التركيز بنجاح.");

    if (cycleCount < 4) {
      cycleCount++;
      switchMode("short");
    } else {
      cycleCount = 1;
      switchMode("long");
    }
  } else {
    showToast("انتهت الاستراحة! لنعد للتركيز.");
    switchMode("focus");
  }

  cycleIndicator.textContent = `الدورة ${cycleCount} من 4`;
  if (settings.autoStart) startTimer();
}

function startTimer() {
  if (timerInterval) return;
  startBtn.disabled = true;
  pauseBtn.disabled = false;

  timerInterval = setInterval(() => {
    if (remainingSeconds > 0) {
      remainingSeconds--;
      updateTimerUI();
    } else {
      handleSessionComplete();
    }
  }, 1000);
}

startBtn.addEventListener("click", startTimer);
pauseBtn.addEventListener("click", stopTimer);
resetBtn.addEventListener("click", () => {
  stopTimer();
  remainingSeconds = totalDuration;
  updateTimerUI();
});

modeTabs.forEach((tab) => {
  tab.addEventListener("click", () => switchMode(tab.dataset.mode));
});

// إدارة المهام
function saveTasks() {
  localStorage.setItem("fp_tasks", JSON.stringify(tasks));
}

function renderTasks() {
  taskList.innerHTML = "";
  const filtered = tasks.filter((t) => {
    if (currentFilter === "pending") return !t.done;
    if (currentFilter === "done") return t.done;
    return true;
  });

  if (filtered.length === 0) {
    taskList.innerHTML = `<li class="task-item" style="justify-content:center;color:var(--text-muted);">لا توجد مهام في هذا القسم حالياً</li>`;
    return;
  }

  filtered.forEach((task) => {
    const li = document.createElement("li");
    li.className = `task-item ${task.done ? "done" : ""} ${task.id === selectedTaskId ? "selected" : ""}`;

    const info = document.createElement("div");
    info.className = "task-info";
    info.title = "انقر لتحديدها كمهمة نشطة للمؤقت";
    info.innerHTML = `
      <strong class="task-name">${task.title}</strong>
      <div class="task-meta">
        <span>${task.category}</span>
        <span>•</span>
        <span>الجلسات: ${task.completedPomodoros} / ${task.estPomodoros}</span>
      </div>
    `;
    info.addEventListener("click", () => {
      selectedTaskId = task.id;
      localStorage.setItem("fp_selectedTask", selectedTaskId);
      updateStatsUI();
      renderTasks();
    });

    const actions = document.createElement("div");
    actions.className = "task-actions";

    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "action-chip chip-done";
    doneBtn.textContent = task.done ? "تراجع" : "إنجاز";
    doneBtn.addEventListener("click", () => {
      task.done = !task.done;
      saveTasks();
      updateStatsUI();
      renderTasks();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "action-chip chip-del";
    delBtn.textContent = "حذف";
    delBtn.addEventListener("click", () => {
      tasks = tasks.filter((t) => t.id !== task.id);
      if (selectedTaskId === task.id) {
        selectedTaskId = null;
        localStorage.removeItem("fp_selectedTask");
      }
      saveTasks();
      updateStatsUI();
      renderTasks();
    });

    actions.append(doneBtn, delBtn);
    li.append(info, actions);
    taskList.appendChild(li);
  });
}

taskForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = taskTitleInput.value.trim();
  if (!title) return;

  const newTask = {
    id: String(Date.now()),
    title,
    category: taskCategoryInput.value,
    estPomodoros: Number(taskEstInput.value) || 1,
    completedPomodoros: 0,
    done: false,
  };

  tasks.unshift(newTask);
  if (!selectedTaskId) {
    selectedTaskId = newTask.id;
    localStorage.setItem("fp_selectedTask", selectedTaskId);
  }

  taskTitleInput.value = "";
  taskEstInput.value = "1";
  saveTasks();
  updateStatsUI();
  renderTasks();
  showToast("تمت إضافة المهمة بنجاح");
});

filterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    filterBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderTasks();
  });
});

document.getElementById("clear-done-btn").addEventListener("click", () => {
  tasks = tasks.filter((t) => !t.done);
  saveTasks();
  updateStatsUI();
  renderTasks();
  showToast("تم تنظيف المهام المكتملة");
});

// تصدير تقرير الإنجاز اليومي كملف نصي
document.getElementById("export-btn").addEventListener("click", () => {
  const date = new Date().toLocaleDateString("ar-EG");
  const lines = [
    `تقرير الإنتاجية اليومي - FocusPro (${date})`,
    `========================================`,
    `الجلسات المكتملة: ${stats.sessions}`,
    `إجمالي دقائق التركيز: ${stats.minutes} دقيقة`,
    `المهام المنجزة: ${tasks.filter((t) => t.done).length} من ${tasks.length}`,
    ``,
    `قائمة المهام:`,
    ...tasks.map((t) => `- [${t.done ? "✓" : " "}] ${t.title} (${t.category}) - ${t.completedPomodoros}/${t.estPomodoros} جلسات`),
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `FocusPro-Report-${Date.now()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
});

// الإعدادات والمظهر
settingsToggle.addEventListener("click", () => {
  document.getElementById("set-focus").value = settings.focus;
  document.getElementById("set-short").value = settings.short;
  document.getElementById("set-long").value = settings.long;
  document.getElementById("set-autostart").checked = settings.autoStart;
  settingsModal.classList.remove("hidden");
});

closeModalBtn.addEventListener("click", () => settingsModal.classList.add("hidden"));

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  settings = {
    focus: Math.max(1, Number(document.getElementById("set-focus").value)),
    short: Math.max(1, Number(document.getElementById("set-short").value)),
    long: Math.max(1, Number(document.getElementById("set-long").value)),
    autoStart: document.getElementById("set-autostart").checked,
  };
  localStorage.setItem("fp_settings", JSON.stringify(settings));
  settingsModal.classList.add("hidden");
  switchMode(currentMode);
  showToast("تم حفظ الإعدادات الجديدة");
});

document.getElementById("reset-stats-btn").addEventListener("click", () => {
  stats = { sessions: 0, minutes: 0 };
  localStorage.setItem("fp_stats", JSON.stringify(stats));
  updateStatsUI();
  settingsModal.classList.add("hidden");
  showToast("تم تصفير الإحصائيات");
});

// تبديل الوضع الليلي والنهاري
const savedTheme = localStorage.getItem("fp_theme") || "light";
document.documentElement.setAttribute("data-theme", savedTheme);
themeToggle.textContent = savedTheme === "dark" ? "☀️ نهاري" : "🌙 ليلي";

themeToggle.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("fp_theme", next);
  themeToggle.textContent = next === "dark" ? "☀️ نهاري" : "🌙 ليلي";
});

// التهيئة الأولية عند فتح الصفحة
updateTimerUI();
updateStatsUI();
renderTasks();