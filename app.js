// Supabase Configuration
const SUPABASE_URL = "https://kpfekjokjpziabdecmoy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_MkU_B4uLFWBM-DbqVIz36A_ppd_Lenh";

let supabaseClient = null;
try {
    if (typeof supabase !== 'undefined') {
        supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
} catch (e) {
    console.error("Gagal menginisiasi Supabase:", e);
}

// System State
let employees = [
    { id: "emp-2", nik: "3401010101590001", name: "Sunardi", role: "Lurah || Laki-laki || - || - || user", department: "Pimpinan", email: "sunardi@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-1", nik: "3401010808880002", name: "Muh. Masruri Mustofa", role: "Carik || Laki-laki || - || - || admin", department: "Sekretariat", email: "masruri@kalidengen.go.id", password: "muhmasru0808", avatar_url: "" },
    { id: "emp-1786507237509", nik: "3401010212960001", name: "Viki Wulandari", role: "Danarta || Perempuan || - || - || user", department: "Keuangan", email: "viki.wulandari@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-4", nik: "3401012211780001", name: "Agus Endarto", role: "Panata Laksana Sarta Pangripta || Laki-laki || - || - || user", department: "Sekretariat", email: "agus.endarto@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-5", nik: "3401012403650001", name: "Subarno", role: "Jagabaya || Laki-laki || - || - || user", department: "Keamanan", email: "subarno@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-6", nik: "3401010807630001", name: "Saridi", role: "Ulu-Ulu || Laki-laki || - || - || user", department: "Kemakmuran", email: "saridi@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-7", nik: "3401013112640001", name: "Sumardi", role: "Kamituwa || Laki-laki || - || - || user", department: "Kemasyarakatan", email: "sumardi@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-8", nik: "3401011209740001", name: "Widi Hartono", role: "Dukuh Kalidengen I || Laki-laki || - || - || user", department: "Kewilayahan (Dukuh)", email: "widi.hartono@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-9", nik: "3401012204930001", name: "Rendi Ardiyanto", role: "Dukuh Kalidengen II || Laki-laki || - || - || user", department: "Kewilayahan (Dukuh)", email: "rendi.ardiyanto@kalidengen.go.id", password: "password123", avatar_url: "" },
    { id: "emp-10", nik: "3401011709810001", name: "Edi Supriyanto", role: "Dukuh Sidatan || Laki-laki || - || - || user", department: "Kewilayahan (Dukuh)", email: "edi.supriyanto@kalidengen.go.id", password: "password123", avatar_url: "" }
];
let attendanceLogs = [];
let dailyJournals = [];
let currentEmployeeId = null;
let clockInterval = null;
let webcamStream = null;
let editingEmployeeId = null;

// ==========================================
// SECURITY UTILITIES (Phase 2 Audit: Anti-XSS)
// ==========================================
function escapeHTML(str) {
    if (typeof str !== 'string') return str;
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

// STORAGE UTILITY (Phase 2 Audit: Base64 to Bucket)
async function uploadBase64ToStorage(base64Data, filename) {
    if (!supabaseClient || !base64Data || !base64Data.startsWith('data:')) return base64Data;
    try {
        const arr = base64Data.split(',');
        const mime = arr[0].match(/:(.*?);/)[1];
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while(n--){
            u8arr[n] = bstr.charCodeAt(n);
        }
        const blob = new Blob([u8arr], {type: mime});
        
        const { data, error } = await supabaseClient
            .storage
            .from('presensi-photos')
            .upload(filename, blob, {
                cacheControl: '3600',
                upsert: true
            });
            
        if (error) throw error;
        
        const { data: publicUrlData } = supabaseClient
            .storage
            .from('presensi-photos')
            .getPublicUrl(filename);
            
        return publicUrlData.publicUrl;
    } catch(err) {
        console.error("Storage upload failed, falling back to base64:", err);
        return base64Data; // Fallback so app doesn't break
    }
}

// Office coordinates & radius configuration (Yogyakarta / Central Java - Kalurahan Kalidengen)
let OFFICE_LAT = -7.892479202623596;
let OFFICE_LNG = 110.08043257988396;
let MAX_RADIUS_METERS = 10000;
let latestDistance = null;
let adminDataSynced = false;
let adminJournalsSynced = false;

// Initialize on DOM load
window.addEventListener("DOMContentLoaded", async () => {
    startClock();
    const attendancePeriodInput = document.getElementById("attendance-period");
    if (attendancePeriodInput) {
        const now = new Date();
        attendancePeriodInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    }
    loadOfficeConfigFromStorage();
    await loadInitialData();
    injectEmployeeSelector();
    updateUserProfileUI();
    syncUIState();
    switchView('public'); // Default view
});

// Load coordinates config from storage
function loadOfficeConfigFromStorage() {
    localStorage.removeItem("apresi_config"); // Force new coordinates for all clients
    if (localStorage.getItem("apresi_config")) {
        const config = JSON.parse(localStorage.getItem("apresi_config"));
        OFFICE_LAT = parseFloat(config.lat);
        OFFICE_LNG = parseFloat(config.lng);
        MAX_RADIUS_METERS = parseInt(config.radius);
    }
    // Populate config fields
    const latField = document.getElementById("config-lat");
    const lngField = document.getElementById("config-lng");
    const radiusField = document.getElementById("config-radius");
    if (latField) latField.value = OFFICE_LAT;
    if (lngField) lngField.value = OFFICE_LNG;
    if (radiusField) radiusField.value = MAX_RADIUS_METERS;
}

// Save Office Config
function saveOfficeConfig() {
    const lat = parseFloat(document.getElementById("config-lat").value);
    const lng = parseFloat(document.getElementById("config-lng").value);
    const radius = parseInt(document.getElementById("config-radius").value);

    if (isNaN(lat) || isNaN(lng) || isNaN(radius)) {
        showToast("Koordinat dan radius tidak valid!", "error");
        return;
    }

    OFFICE_LAT = lat;
    OFFICE_LNG = lng;
    MAX_RADIUS_METERS = radius;

    localStorage.setItem("apresi_config", JSON.stringify({ lat, lng, radius }));
    showToast("Konfigurasi kantor berhasil disimpan!", "success");
    getCurrentGPS(); // Recalculate
}


// Load data from Supabase (with LocalStorage fallback)
async function loadInitialData() {
    let supabaseSuccess = false;

    if (supabaseClient) {
        try {
            // OPTIMIZATION: Initial load only fetches TODAY's logs for the Public Dashboard.
            // Journals and historical logs are lazy-loaded upon login to save massive bandwidth.
            const todayStr = new Date().toLocaleDateString('en-CA');

            const [empRes, logRes] = await Promise.all([
                supabaseClient.from('employees').select('*'),
                supabaseClient.from('attendance_logs').select('id, employee_id, name, date, check_in_time, check_out_time, status, detail, type, working_hours, created_at, photo_data').eq('date', todayStr).order('created_at', { ascending: false })
            ]);

            if (!empRes.error && empRes.data) {
                if (empRes.data.length > 0) {
                    employees = empRes.data;
                } else {
                    await supabaseClient.from('employees').insert(employees);
                }
                supabaseSuccess = true;
            }

            if (!logRes.error && logRes.data) {
                attendanceLogs = logRes.data;
                supabaseSuccess = true;
            }
        } catch (err) {
            console.error("Gagal terhubung ke database Supabase:", err);
        }
    }


    if (!supabaseSuccess) {
        console.log("Memuat data dari LocalStorage...");
        if (localStorage.getItem("apresi_employees")) {
            employees = JSON.parse(localStorage.getItem("apresi_employees"));
        } else {
            localStorage.setItem("apresi_employees", JSON.stringify(employees));
        }

        if (localStorage.getItem("apresi_logs")) {
            attendanceLogs = JSON.parse(localStorage.getItem("apresi_logs"));
        } else {
            localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));
        }

        if (localStorage.getItem("apresi_journals")) {
            dailyJournals = JSON.parse(localStorage.getItem("apresi_journals"));
        } else {
            localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));
        }
    }

    // Removed auto-select so user stays "unauthenticated" until they pick an account
    if (currentEmployeeId && !employees.some(e => e.id === currentEmployeeId)) {
        currentEmployeeId = null;
    }
}

// Digital Clock
function startClock() {
    const clockEl = document.getElementById("clock");
    const dateEl = document.getElementById("date");
    const optionsDate = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    
    function update() {
        const now = new Date();
        if (clockEl) clockEl.textContent = now.toLocaleTimeString('id-ID', { hour12: false });
        if (dateEl) dateEl.textContent = now.toLocaleDateString('id-ID', optionsDate);
    }
    update();
    clockInterval = setInterval(update, 1000);
}

// Check Admin role
function isCurrentUserAdmin() {
    const current = getCurrentEmployee();
    if (!current) return false;
    
    // Explicit Super Admin authorization for Muh Masruri Mustofa
    if (current.nik === "3401010808880002" || current.name.toLowerCase().includes("masruri")) {
        return true;
    }
    
    const extra = parseEmployeeExtra(current);
    if (extra.privilege === "admin") return true;
    
    const role = (extra.role || "").toLowerCase();
    const dept = (current.department || "").toLowerCase();
    return role.includes("admin") || role.includes("kepala") || dept.includes("admin");
}

// SPA Navigation
function switchView(viewName) {
    stopCameraStream();

    if (viewName === 'admin') {
        if (!currentEmployeeId) {
            showToast("Silakan pilih akun pamong terlebih dahulu!", "warning");
            switchView('public');
            return;
        }
        if (!isCurrentUserAdmin()) {
            showToast("Akses ditolak! Menu Admin hanya untuk Kepala Kantor / Admin.", "error");
            switchView('public');
            return;
        }
        
        // Check PIN protection
        if (sessionStorage.getItem("apresi_admin_unlocked") !== "true") {
            document.getElementById("admin-password-modal").style.display = "flex";
            document.getElementById("admin-pin-input").value = "";
            document.getElementById("admin-pin-input").focus();
            return;
        }
    }

    document.querySelectorAll(".view-panel").forEach(panel => panel.classList.remove("active"));
    document.querySelectorAll(".sidebar .nav-item").forEach(item => item.classList.remove("active"));

    const employee = getCurrentEmployee();

    if (viewName === "public") {
        document.getElementById("view-public").classList.add("active");
        document.getElementById("nav-public").classList.add("active");
        document.getElementById("welcome-message").textContent = "Dashboard Kinerja & Kehadiran Pamong";
        document.getElementById("welcome-subtext").textContent = "Monitor status kehadiran seluruh aparatur hari ini.";
        renderPublicDashboard();
    } else if (viewName === "employee") {
        if (!currentEmployeeId) {
            showToast("Silakan pilih akun pamong dari menu dropdown di atas!", "warning");
            return;
        }
        document.getElementById("view-employee").classList.add("active");
        document.getElementById("nav-employee").classList.add("active");
        document.getElementById("welcome-message").textContent = `Selamat Datang, ${employee.name}!`;
        document.getElementById("welcome-subtext").textContent = "Kelola kehadiran dan laporkan aktivitas harian Anda.";
        switchEmployeeSubtab('presensi');
        // Reset subtab selectors
        document.querySelector('input[name="emp_subtab"][value="presensi"]').checked = true;
    } else if (viewName === "profile") {
        if (!currentEmployeeId) {
            showToast("Silakan pilih akun pamong dari menu dropdown di atas!", "warning");
            return;
        }
        document.getElementById("view-profile").classList.add("active");
        document.getElementById("nav-profile").classList.add("active");
        document.getElementById("welcome-message").textContent = "Profil Saya";
        document.getElementById("welcome-subtext").textContent = "Lengkapi detail identitas diri Anda di sini.";
        loadProfileForm();
    } else if (viewName === "admin") {
        document.getElementById("view-admin").classList.add("active");
        document.getElementById("nav-admin").classList.add("active");
        document.getElementById("welcome-message").textContent = "Panel Admin Lurah / Carik";
        document.getElementById("welcome-subtext").textContent = "Persetujuan kinerja dan evaluasi TPP Pamong Kalidengen.";
        switchAdminSubtab('monitoring');
        // Reset subtab selectors
        document.querySelector('input[name="admin_subtab"][value="monitoring"]').checked = true;
    } else if (viewName === "matrik") {
        if (!currentEmployeeId) {
            showToast("Silakan pilih akun pamong!", "warning");
            return;
        }
        const v = document.getElementById("view-matrik"); if(v) v.classList.add("active");
        const n = document.getElementById("nav-matrik"); if(n) n.classList.add("active");
        document.getElementById("welcome-message").textContent = "Matrik Realisasi Kinerja";
        document.getElementById("welcome-subtext").textContent = "Isi capaian kinerja Anda setiap bulan.";
        if (typeof initMatrikView === "function") initMatrikView();
    } else if (viewName === "tukin-admin") {
        if (!isCurrentUserAdmin()) {
            showToast("Akses ditolak!", "error");
            return;
        }
        const v2 = document.getElementById("view-tukin-admin"); if(v2) v2.classList.add("active");
        const n2 = document.getElementById("nav-tukin-admin"); if(n2) n2.classList.add("active");
        document.getElementById("welcome-message").textContent = "Rekapitulasi Tunjangan Kinerja";
        document.getElementById("welcome-subtext").textContent = "Hitung Tukin final menggunakan formula 60:40.";
        if (typeof initTukinAdminView === "function") initTukinAdminView();
    }
}

// Admin PIN Verification
function verifyAdminPIN() {
    const pin = document.getElementById("admin-pin-input").value;
    if (pin === "admin123") {
        sessionStorage.setItem("apresi_admin_unlocked", "true");
        document.getElementById("admin-password-modal").style.display = "none";
        showToast("PIN Berhasil Diverifikasi! Akses Panel Admin dibuka.", "success");
        switchView("admin");
    } else {
        showToast("PIN Admin salah!", "error");
        document.getElementById("admin-pin-input").value = "";
        document.getElementById("admin-pin-input").focus();
    }
}

function closeAdminPINModal() {
    document.getElementById("admin-password-modal").style.display = "none";
    switchView("public");
}

// Switch Employee sub-tabs
function switchEmployeeSubtab(tabName) {
    document.querySelectorAll(".employee-subtab-panel").forEach(panel => panel.style.display = "none");
    
    if (tabName === 'presensi') {
        document.getElementById("emp-subtab-presensi").style.display = "block";
        checkTodayAttendanceState();
        getCurrentGPS();
    } else if (tabName === 'jurnal') {
        document.getElementById("emp-subtab-jurnal").style.display = "block";
        // Set default date for journal input as today
        document.getElementById("journal-date").value = new Date().toLocaleDateString('en-CA');
        renderPersonalJournals();
    }
}

// Switch Admin sub-tabs
function switchAdminSubtab(tabName) {
    document.querySelectorAll(".admin-subtab-panel").forEach(panel => panel.style.display = "none");

    if (tabName === 'monitoring') {
        document.getElementById("admin-subtab-monitoring").style.display = "block";
        updateAdminStats();
        renderAdminLogs();
        renderAdminEmployeeManageList();
    } else if (tabName === 'jurnal-v2') {
        document.getElementById("admin-subtab-jurnal-v2").style.display = "block";
        switchAdminJurnalV2View('list');
    } else if (tabName === 'persetujuan') {
        document.getElementById("admin-subtab-persetujuan").style.display = "block";
        renderAdminApprovalList();
    } else if (tabName === 'tukin') {
        document.getElementById("admin-subtab-tukin").style.display = "block";
        if (typeof initTukinAdminView === "function") initTukinAdminView();
    } else if (tabName === 'konfigurasi') {
        document.getElementById("admin-subtab-konfigurasi").style.display = "block";
        loadOfficeConfigFromStorage();
    } else if (tabName === 'analitik') {
        document.getElementById("admin-subtab-analitik").style.display = "block";
        initAnalyticsDashboard();
    }
}

// User Profile management
function getCurrentEmployee() {
    return employees.find(emp => emp.id === currentEmployeeId) || null;
}

function updateUserProfileUI() {
    const current = getCurrentEmployee();
    const adminNav = document.getElementById("nav-admin");
    const avatarEl = document.getElementById("avatar-initial");

    if (!current) {
        document.getElementById("profile-name").textContent = "Belum Login";
        document.getElementById("profile-role").textContent = "-";
        avatarEl.textContent = "?";
        adminNav.style.display = "none";
        if (document.getElementById("nav-matrik")) document.getElementById("nav-matrik").style.display = "none";
        
        return;
    }

    const extra = parseEmployeeExtra(current);
    document.getElementById("profile-name").textContent = current.name;
    document.getElementById("profile-role").textContent = extra.role;

    const initials = current.name.split(" ").map(n => n[0]).slice(0,2).join("").toUpperCase();
    
    if (current.avatar_url) {
        avatarEl.innerHTML = `<img src="${current.avatar_url}" style="width:100%; height:100%; object-fit:cover; border-radius:50%;">`;
    } else {
        avatarEl.textContent = initials;
    }

    if (document.getElementById("nav-matrik")) document.getElementById("nav-matrik").style.display = "block";

    if (isCurrentUserAdmin()) {
        adminNav.style.display = "block";
        
    } else {
        adminNav.style.display = "none";
        
        if (document.getElementById("view-admin").classList.contains("active")) {
            switchView('public');
        }
    }
}

// User Extra Info Pack/Unpack Helpers
function parseEmployeeExtra(emp) {
    const data = {
        role: emp.role || "",
        gender: "Laki-laki",
        phone: "-",
        address: "-",
        privilege: "user"
    };
    if (emp.role && emp.role.includes(" || ")) {
        const parts = emp.role.split(" || ");
        data.role = parts[0].trim();
        data.gender = parts[1] ? parts[1].trim() : "Laki-laki";
        data.phone = parts[2] ? parts[2].trim() : "-";
        data.address = parts[3] ? parts[3].trim() : "-";
        data.privilege = parts[4] ? parts[4].trim() : "user";
    }
    
    // Safety Rule: Muh Masruri Mustofa is always an administrator
    if (emp.nik === "3401010808880002" || (emp.name && emp.name.toLowerCase().includes("masruri"))) {
        data.privilege = "admin";
    }
    return data;
}

function packEmployeeExtra(role, gender, phone, address, privilege = "user") {
    // Safety Rule: Muh Masruri Mustofa cannot be demoted
    let finalPrivilege = privilege;
    if (role.toLowerCase().includes("masruri")) {
        finalPrivilege = "admin";
    }
    return `${role} || ${gender} || ${phone} || ${address} || ${finalPrivilege}`;
}

// Attachment File Upload Helper
let currentAttachmentData = null;
// Image Compression Helper
function compressImage(base64Str, maxWidth, maxHeight, quality, callback) {
    const img = new Image();
    img.onload = function() {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > height) {
            if (width > maxWidth) {
                height = Math.round(height *= maxWidth / width);
                width = maxWidth;
            }
        } else {
            if (height > maxHeight) {
                width = Math.round(width *= maxHeight / height);
                height = maxHeight;
            }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        callback(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = function() { callback(base64Str); };
    img.src = base64Str;
}

function handleAttachmentUpload(event, type) {
    const file = event.target.files[0];
    if (!file) return;

    // Check if it's an image
    if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = function(e) {
            compressImage(e.target.result, 800, 800, 0.6, function(compressedStr) {
                currentAttachmentData = compressedStr;
                document.getElementById(`${type}-attachment-data`).value = compressedStr;
                showToast("Foto berhasil dikompres dan diunggah!", "success");
            });
        };
        reader.readAsDataURL(file);
    } else {
        // If PDF or other file, just read as base64 (might still be large, but we accept it for now)
        const reader = new FileReader();
        reader.onload = function(e) {
            currentAttachmentData = e.target.result;
            document.getElementById(`${type}-attachment-data`).value = e.target.result;
            showToast("File lampiran berhasil diunggah!", "success");
        };
        reader.readAsDataURL(file);
    }
}

function injectEmployeeSelector() {
    const selector = document.getElementById("demo-user-select");
    if (!selector) return;

    let optionsHtml = `<option value="" disabled ${!currentEmployeeId ? 'selected' : ''}>-- Pilih Akun Pamong --</option>`;
    employees.forEach(emp => {
        const extra = parseEmployeeExtra(emp);
        optionsHtml += `<option value="${emp.id}" ${emp.id === currentEmployeeId ? 'selected' : ''}>${emp.name} (${extra.role})</option>`;
    });

    selector.innerHTML = optionsHtml;
}

let pendingActiveUserId = null;
let pendingRedirectView = null;

async function changeActiveUser(id) {
    if (id === currentEmployeeId) return;

    const emp = employees.find(e => e.id === id);
    if (!emp) return;

    pendingActiveUserId = id;
    pendingRedirectView = null;

    document.getElementById("pamong-password-title").textContent = `Konfirmasi Sandi: ${emp.name}`;
    document.getElementById("pamong-password-input").value = "";
    document.getElementById("pamong-password-modal").style.display = "flex";
    document.getElementById("pamong-password-input").focus();
}

function closePamongPasswordModal() {
    document.getElementById("pamong-password-modal").style.display = "none";
    pendingActiveUserId = null;
    pendingRedirectView = null;
    
    // Revert dropdown select back to currentEmployeeId
    const selector = document.getElementById("demo-user-select");
    if (selector) {
        selector.value = currentEmployeeId;
    }
}

async function verifyPamongPassword() {
    const inputPass = document.getElementById("pamong-password-input").value;
    if (!pendingActiveUserId) return;

    const emp = employees.find(e => e.id === pendingActiveUserId);
    if (!emp) return;

    const btnSubmit = document.querySelector("#pamong-password-modal .btn-primary");
    const inputEl = document.getElementById("pamong-password-input");
    
    inputEl.disabled = true;
    if (btnSubmit) btnSubmit.textContent = "Memverifikasi...";

    try {
        let authSuccess = false;

        // 1. Try to Login via Supabase Auth
        if (supabaseClient) {
            const { data, error } = await supabaseClient.auth.signInWithPassword({
                email: emp.email,
                password: inputPass
            });

            if (error) {
                // 2. Auto-Migrate (Signup) if not registered
                if (error.message.includes("Invalid login credentials") || error.status === 400) {
                    const { data: signUpData, error: signUpError } = await supabaseClient.auth.signUp({
                        email: emp.email,
                        password: inputPass
                    });
                    
                    if (signUpError) {
                        showToast("Sandi salah atau gagal autentikasi!", "error");
                    } else {
                        authSuccess = true; // First time claim success
                    }
                } else {
                    showToast("Gagal login: " + error.message, "error");
                }
            } else {
                authSuccess = true;
            }
        } else {
            // Fallback for local testing if no supabase
            authSuccess = (inputPass === (emp.password || "password123"));
        }

        if (authSuccess) {
            currentEmployeeId = pendingActiveUserId;
            sessionStorage.removeItem("apresi_admin_unlocked");
            
            // OPTIMIZATION: Lazy Load scoped data to save 90% bandwidth for normal pamong!
            if (btnSubmit) btnSubmit.textContent = "Menyiapkan Data...";
            try {
                const thirtyDaysAgo = new Date();
                thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
                const dateStr = thirtyDaysAgo.toLocaleDateString('en-CA');
                
                let logQuery = supabaseClient.from('attendance_logs').select('id, employee_id, name, date, check_in_time, check_out_time, status, detail, type, working_hours, created_at, photo_data').gte('date', dateStr).order('created_at', { ascending: false });
                let journalQuery = supabaseClient.from('daily_journals').select('*').gte('date', dateStr).order('created_at', { ascending: false });
                
                // OPTIMIZATION: Always slice data just for this user upon login for lightning-fast speeds.
                // Admins will fetch global data manually via "Segarkan Data" buttons when needed.
                logQuery = logQuery.eq('employee_id', currentEmployeeId);
                journalQuery = journalQuery.eq('employee_id', currentEmployeeId);
                
                const [lRes, jRes] = await Promise.all([logQuery, journalQuery]);
                
                if (!lRes.error && lRes.data) {
                    // Combine with today's public logs so landing page doesn't break
                    const newLogs = lRes.data;
                    const publicTodayLogs = attendanceLogs.filter(l => l.date === new Date().toLocaleDateString('en-CA') && !newLogs.some(nl => nl.id === l.id));
                    attendanceLogs = [...newLogs, ...publicTodayLogs];
                }
                if (!jRes.error && jRes.data) {
                    dailyJournals = jRes.data;
                }
            } catch(fetchErr) {
                console.error("Gagal menarik riwayat data:", fetchErr);
            }

            updateUserProfileUI();
            syncUIState();
            showToast(`Selamat datang, ${emp.name}!`, "success");
            document.getElementById("pamong-password-modal").style.display = "none";

            if (pendingRedirectView) {
                switchView(pendingRedirectView);
            }

            pendingActiveUserId = null;
            pendingRedirectView = null;
        } else {
            inputEl.value = "";
            inputEl.focus();
        }
    } catch (e) {
        showToast("Terjadi kesalahan sistem.", "error");
        console.error(e);
    } finally {
        inputEl.disabled = false;
        if (btnSubmit) btnSubmit.textContent = "Login Akun";
    }
}

// Toggle WFO/WFH Form
function togglePresenceTypeInputs() {
    const type = document.querySelector('input[name="presence_type"]:checked').value;
    
    document.getElementById("fields-wfo").style.display = "none";
    document.getElementById("fields-wfh").style.display = "none";
    document.getElementById("fields-absen").style.display = "none";
    document.getElementById("camera-section").style.display = "block";
    document.getElementById("btn-checkin").textContent = "Check-In Presensi";

    if (type === "WFO") {
        document.getElementById("fields-wfo").style.display = "block";
        getCurrentGPS();
    } else if (type === "WFH") {
        document.getElementById("fields-wfh").style.display = "block";
    } else if (type === "ABSEN") {
        document.getElementById("fields-absen").style.display = "block";
        document.getElementById("camera-section").style.display = "none";
        document.getElementById("btn-checkin").textContent = "Kirim Permohonan Izin / Cuti";
        stopCameraStream();
    }
}

// Calculate Distance using Haversine Formula (Meters)
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Earth radius in meters
    const rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    
    return R * c;
}

// Real Geolocation
function getCurrentGPS() {
    const coordsInput = document.getElementById("wfo-coords");
    const distanceHint = document.getElementById("wfo-distance-hint");

    if (!coordsInput) return;

    if (!navigator.geolocation) {
        coordsInput.value = "GPS tidak didukung oleh browser Anda";
        return;
    }

    coordsInput.value = "Mendapatkan koordinat...";
    distanceHint.textContent = "";

    navigator.geolocation.getCurrentPosition(
        (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            
            coordsInput.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

            const distance = calculateDistance(lat, lng, OFFICE_LAT, OFFICE_LNG);
            latestDistance = distance;
            
            if (distance < 1000) {
                distanceHint.textContent = `Jarak ke kantor: ${Math.round(distance)} meter (${distance <= MAX_RADIUS_METERS ? 'Dalam Radius Kantor' : 'Di Luar Radius Kantor'})`;
                distanceHint.style.color = distance <= MAX_RADIUS_METERS ? 'var(--success)' : 'var(--warning)';
            } else {
                distanceHint.textContent = `Jarak ke kantor: ${(distance / 1000).toFixed(2)} km (Di Luar Radius Kantor)`;
                distanceHint.style.color = 'var(--danger)';
            }
        },
        (error) => {
            console.error("GPS Error:", error);
            coordsInput.value = `${OFFICE_LAT.toFixed(6)}, ${OFFICE_LNG.toFixed(6)} (Lokasi Kantor - GPS Mati)`;
            distanceHint.textContent = "Gagal memindai lokasi. Memakai koordinat kantor.";
            distanceHint.style.color = 'var(--warning)';
            latestDistance = 0; // Bypass warning for local demo if GPS fails
        },
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
    );
}

// Work Schedule – Kalurahan Kalidengen (Peraturan Resmi)
// Senin-Kamis : masuk 07.30, pulang 15.45, istirahat 12.00-12.30
// Jumat       : masuk 07.30, pulang 15.30, istirahat 11.30-12.30
// Toleransi presensi : 30 menit sebelum & sesudah jadwal
function getPresenceTimeConfig() {
    const now = new Date();
    const day = now.getDay(); // 0=Minggu, 1=Senin ... 5=Jumat, 6=Sabtu

    if (day === 0 || day === 6) {
        return { isWorkday: false };
    }

    if (day === 5) { // Jumat
        return {
            isWorkday: true,
            dayLabel: "Jum'at",
            startTime: "07:30",      // jam masuk resmi
            endTime:   "15:30",      // jam pulang resmi
            breakStart: "11:30",
            breakEnd:   "12:30",
            // Check-in window: 07:00 – 08:00 (toleransi 30 menit)
            inStart:   "07:00",
            inEnd:     "08:00",
            // Batas "Terlambat": setelah 07:30
            lateAfter: "07:30",
            // Check-out window: 15:00 – 16:00 (toleransi 30 menit)
            outStart:  "15:00",
            outEnd:    "16:00",
            // Pulang resmi: 15:30 – checkout sebelum ini = Pulang Cepat
            earlyBefore: "15:30"
        };
    } else { // Senin – Kamis
        return {
            isWorkday: true,
            dayLabel: "Senin–Kamis",
            startTime: "07:30",
            endTime:   "15:45",
            breakStart: "12:00",
            breakEnd:   "12:30",
            // Check-in window: 07:00 – 08:00
            inStart:   "07:00",
            inEnd:     "08:00",
            lateAfter: "07:30",
            // Check-out window: 15:15 – 16:15
            outStart:  "15:15",
            outEnd:    "16:15",
            earlyBefore: "15:45"
        };
    }
}

// Helper: parse "HH:MM" to total minutes since midnight
function timeToMinutes(timeStr) {
    const [h, m] = timeStr.split(":").map(Number);
    return h * 60 + m;
}

// Check Presence State & Lock
function checkTodayAttendanceState() {
    const now = new Date();
    const today = now.toLocaleDateString('en-CA');
    const logToday = attendanceLogs.find(l => l.employee_id === currentEmployeeId && l.date === today);

    const btnCheckin  = document.getElementById("btn-checkin");
    const btnCheckout = document.getElementById("btn-checkout");
    const scheduleInfo = document.getElementById("schedule-info");
    const timeConfig  = getPresenceTimeConfig();

    if (!btnCheckin) return;

    if (scheduleInfo) {
        if (!timeConfig.isWorkday) {
            scheduleInfo.innerHTML = "🏖️ Hari ini Libur Akhir Pekan";
        } else {
            let infoHtml = `📅 Jadwal ${timeConfig.dayLabel}: Masuk ${timeConfig.startTime} – Pulang ${timeConfig.endTime}`;
            
            if (logToday) {
                if (logToday.type === "ABSEN") {
                    infoHtml += `<br><span style="color:var(--warning);">Tercatat Izin/Cuti</span>`;
                } else {
                    infoHtml += `<br><span style="color:var(--success);">Tercatat Masuk: ${logToday.check_in_time} WIB</span>`;
                    if (logToday.check_out_time) {
                        infoHtml += `<br><span style="color:var(--primary);">Tercatat Pulang: ${logToday.check_out_time} WIB (${logToday.working_hours} Jam)</span>`;
                    }
                }
            }
            
            scheduleInfo.innerHTML = infoHtml;
        }
    }

    if (!timeConfig.isWorkday) {
        btnCheckin.style.display = "block";
        btnCheckin.disabled = true;
        btnCheckin.textContent = "🏖️ Hari Ini Libur Akhir Pekan";
        btnCheckout.style.display = "none";
        return;
    }

    const nowMins = now.getHours() * 60 + now.getMinutes();

    if (logToday) {
        if (logToday.type === "ABSEN") {
            btnCheckin.style.display  = "block";
            btnCheckin.disabled = true;
            btnCheckin.textContent = `✅ Sudah Izin (${logToday.status})`;
            btnCheckout.style.display = "none";
        } else if (logToday.check_out_time) {
            btnCheckin.style.display  = "block";
            btnCheckin.disabled = true;
            btnCheckin.textContent = `✅ Selesai Kerja Hari Ini`;
            btnCheckout.style.display = "none";
        } else {
            const outStartMins  = timeToMinutes(timeConfig.outStart);

            btnCheckin.style.display  = "none";
            btnCheckout.style.display = "block";

            // Allow check-out anytime after check-in, just label it if it's early
            btnCheckout.disabled = false;
            btnCheckout.textContent = (nowMins < outStartMins) ? "⏳ Pulang Cepat (Lebih Awal)" : "Check-Out Presensi";
        }
    } else {
        const inStartMins = timeToMinutes(timeConfig.inStart);
        const inEndMins   = timeToMinutes(timeConfig.inEnd);
        const isCheckinOpen = nowMins >= inStartMins && nowMins <= inEndMins;

        btnCheckin.style.display  = "block";
        btnCheckout.style.display = "none";
        togglePresenceTypeInputs();

        const type = document.querySelector('input[name="presence_type"]:checked')?.value || "WFO";
        
        const isEarly = nowMins < inStartMins;
        if (type === "WFO" && isEarly) {
            btnCheckin.disabled = true;
            const remain = inStartMins - nowMins;
            btnCheckin.textContent = `⏳ Check-In Dibuka Pukul ${timeConfig.inStart} (${remain} menit lagi)`;
        } else {
            btnCheckin.disabled = false;
            btnCheckin.textContent = type === "ABSEN" ? "Kirim Permohonan Izin / Cuti" : "Check-In Presensi";
        }
    }
}

// Real Webcam Handling
async function initRealCamera() {
    const video = document.getElementById("webcam-video");
    const placeholderImg = document.getElementById("camera-feed-placeholder");
    const photoPreview = document.getElementById("photo-preview");
    const statusDot = document.getElementById("camera-dot");
    const statusLabel = document.getElementById("camera-status-label");
    const toggleBtn = document.getElementById("btn-toggle-camera");

    if (webcamStream) {
        stopCameraStream();
        return;
    }

    try {
        webcamStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false
        });

        video.srcObject = webcamStream;
        video.style.display = "block";
        placeholderImg.style.display = "none";
        photoPreview.style.display = "none";

        statusDot.className = "status-dot active";
        statusLabel.textContent = "Kamera Riil Aktif";
        toggleBtn.textContent = "Matikan Kamera";
        toggleBtn.className = "btn btn-danger";
        toggleBtn.style.width = "auto";
        toggleBtn.style.padding = "0.25rem 0.75rem";
        toggleBtn.style.fontSize = "0.75rem";
    } catch (err) {
        console.error("Webcam access error:", err);
        showToast("Gagal mengakses kamera perangkat!", "error");
    }
}

function capturePhotoBase64() {
    const video = document.getElementById("webcam-video");
    if (!video || !webcamStream) return "";
    
    const canvas = document.createElement("canvas");
    const targetWidth = 480;
    const targetHeight = (video.videoHeight / video.videoWidth) * targetWidth || 360;
    
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    return canvas.toDataURL("image/jpeg", 0.6); 
}

function stopCameraStream() {
    const video = document.getElementById("webcam-video");
    const placeholderImg = document.getElementById("camera-feed-placeholder");
    const photoPreview = document.getElementById("photo-preview");
    const statusDot = document.getElementById("camera-dot");
    const statusLabel = document.getElementById("camera-status-label");
    const toggleBtn = document.getElementById("btn-toggle-camera");

    if (webcamStream) {
        webcamStream.getTracks().forEach(track => track.stop());
        webcamStream = null;
    }

    if (video) {
        video.srcObject = null;
        video.style.display = "none";
    }
    if (placeholderImg) placeholderImg.style.display = "block";
    if (photoPreview) photoPreview.style.display = "none";

    if (statusDot) statusDot.className = "status-dot";
    if (statusLabel) statusLabel.textContent = "Kamera Tidak Aktif";
    if (toggleBtn) {
        toggleBtn.textContent = "Aktifkan Kamera";
        toggleBtn.className = "btn btn-primary";
        toggleBtn.style.width = "auto";
        toggleBtn.style.padding = "0.25rem 0.75rem";
        toggleBtn.style.fontSize = "0.75rem";
    }
}

// Check-In Action
async function performCheckIn() {
    const type = document.querySelector('input[name="presence_type"]:checked').value;
    const today = new Date().toLocaleDateString('en-CA');

    // Double check today
    if (attendanceLogs.some(l => l.employee_id === currentEmployeeId && l.date === today)) {
        showToast("Anda sudah check-in hari ini!", "warning");
        return;
    }

    if (type === "WFO") {
        if (latestDistance === null) {
            showToast("Harap pindai lokasi GPS Anda terlebih dahulu!", "warning");
            return;
        }
        if (latestDistance > MAX_RADIUS_METERS) {
            showToast(`Anda berada di luar radius kantor (${Math.round(latestDistance)}m)! Check-in WFO ditolak.`, "error");
            return;
        }
    }

    if (type === "WFH") {
        const loc = document.getElementById("wfh-location").value.trim();
        const task = document.getElementById("wfh-notes").value.trim();
        const attachment = document.getElementById("wfh-attachment-data").value;
        
        if (!loc || !task || !attachment) {
            showToast("Harap isi Lokasi, Tugas, dan Unggah Surat Tugas/Lampiran!", "error");
            return;
        }
    }

    if (type === "ABSEN") {
        const reason = document.getElementById("absen-reason").value;
        const notes = document.getElementById("absen-notes").value || "Tanpa Keterangan";
        const attachment = document.getElementById("absen-attachment-data").value || "";
        
        if (!attachment) {
            showToast("Harap unggah surat keterangan dokter atau surat izin terlebih dahulu!", "error");
            return;
        }

        await savePresenceLog(type, "00:00", null, `Izin: ${reason} (${notes})`, "Izin", attachment);
        
        // Reset Attachment inputs
        document.getElementById("absen-attachment-data").value = "";
        document.getElementById("absen-file").value = "";
        currentAttachmentData = null;
        return;
    }

    // Camera & GPS Verification
    let photoData = "";
    if (webcamStream) {
        photoData = capturePhotoBase64();
        const photoPreview = document.getElementById("photo-preview");
        photoPreview.src = photoData;
        photoPreview.style.display = "block";
        document.getElementById("webcam-video").style.display = "none";
    }

    const scannerLine = document.getElementById("scanner-line");
    const faceOverlay = document.getElementById("face-overlay");
    const btnCheckin = document.getElementById("btn-checkin");

    btnCheckin.disabled = true;
    if (scannerLine) scannerLine.style.display = "block";
    if (faceOverlay) faceOverlay.style.display = "flex";

    setTimeout(async () => {
        if (scannerLine) scannerLine.style.display = "none";
        if (faceOverlay) faceOverlay.style.display = "none";

        const now = new Date();
        const checkInTimeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        
        let status = "Tepat Waktu";
        if (type === "WFO") {
            const timeConfig = getPresenceTimeConfig();
            const lateAfterMins = timeToMinutes(timeConfig.lateAfter || "07:30");
            const nowMins = now.getHours() * 60 + now.getMinutes();
            if (nowMins > lateAfterMins) {
                status = "Terlambat";
            }
        }

        let detail = "";
        let attachment = "";
        if (type === "WFO") {
            detail = `WFO - ${document.getElementById("wfo-coords").value}`;
        } else {
            const loc = document.getElementById("wfh-location").value;
            const task = document.getElementById("wfh-notes").value;
            attachment = document.getElementById("wfh-attachment-data").value || "";
            detail = `WFH - Lokasi: ${loc} (Tugas: ${task})`;
        }

        const finalPhoto = photoData || attachment || "";
        await savePresenceLog(type, checkInTimeStr, null, detail, status, finalPhoto);
        
        // Reset WFH attachments
        if (type === "WFH") {
            document.getElementById("wfh-attachment-data").value = "";
            document.getElementById("wfh-file").value = "";
            currentAttachmentData = null;
        }
        stopCameraStream();
    }, 2000);
}

// Check-Out Action
async function performCheckOut() {
    // ANTI FAT-FINGER: Mencegah pamong tidak sengaja absen pulang
    if (!confirm("Apakah Anda yakin ingin mengakhiri jam kerja dan absen pulang sekarang?")) {
        return; // Batal absen pulang jika pencet Tidak/Batal
    }

    const today = new Date().toLocaleDateString('en-CA');
    const logIndex = attendanceLogs.findIndex(l => l.employee_id === currentEmployeeId && l.date === today);

    if (logIndex === -1) {
        showToast("Data log masuk tidak ditemukan!", "error");
        return;
    }

    const now = new Date();
    const checkOutTimeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const nowMins = now.getHours() * 60 + now.getMinutes();

    // Determine checkout status
    const timeConfig = getPresenceTimeConfig();
    let checkoutStatus = "Normal";
    if (timeConfig.isWorkday && timeConfig.earlyBefore) {
        const earlyMins  = timeToMinutes(timeConfig.earlyBefore);
        if (nowMins < earlyMins) {
            checkoutStatus = "Pulang Cepat";
        }
    }

    // Calculate working hours (subtract break time)
    const checkinTimeRaw = attendanceLogs[logIndex].check_in_time;
    const [inH, inM] = checkinTimeRaw.split(":").map(Number);
    const outH = now.getHours();
    const outM = now.getMinutes();

    let diffHours   = outH - inH;
    let diffMinutes = outM - inM;
    if (diffMinutes < 0) { diffHours -= 1; diffMinutes += 60; }

    // Deduct break time
    let breakMinutes = 0; 
    if (timeConfig.breakStart && timeConfig.breakEnd) {
        const breakStartMins = timeToMinutes(timeConfig.breakStart);
        if (nowMins >= breakStartMins) {
            breakMinutes = timeToMinutes(timeConfig.breakEnd) - breakStartMins;
        }
    }
    const totalMins   = diffHours * 60 + diffMinutes - breakMinutes;
    const workingHours = parseFloat(Math.max(0, totalMins / 60).toFixed(1));

    const checkoutDetail = checkoutStatus === "Pulang Cepat"
        ? `Pulang pukul ${checkOutTimeStr} (Lebih awal dari ${timeConfig.earlyBefore})`
        : `Pulang pukul ${checkOutTimeStr}`;
        
    const newDetail = attendanceLogs[logIndex].detail + " | " + checkoutDetail;

    const updatedLog = {
        ...attendanceLogs[logIndex],
        check_out_time: checkOutTimeStr,
        working_hours:  workingHours,
        detail: newDetail
    };

    let pushSuccess = false;
    if (supabaseClient) {
        try {
            const { error } = await supabaseClient.from('attendance_logs').update({
                check_out_time:   checkOutTimeStr,
                working_hours:    workingHours,
                detail:           newDetail
            }).eq('id', updatedLog.id);
            if (!error) pushSuccess = true;
        } catch (e) {
            console.error("Gagal update checkout ke Supabase:", e);
        }
    }

    attendanceLogs[logIndex] = updatedLog;
    localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));

    if (checkoutStatus === "Pulang Cepat") {
        showToast(`⚠️ Check-Out berhasil — Pulang sebelum ${timeConfig.earlyBefore} (Pulang Cepat).`, "warning");
    } else {
        showToast("✅ Berhasil Check-Out! Selamat beristirahat.", "success");
    }
    syncUIState();
}

// Log Saver
async function savePresenceLog(type, checkIn, checkOut, detail, status, photoData) {
    const employee = getCurrentEmployee();
    const today = new Date().toLocaleDateString('en-CA');

    let finalCheckOut = checkOut;
    let finalWorkingHours = 0;
    if (type === "WFH" || type === "ABSEN") {
        finalCheckOut = "15:45"; // Auto-complete for offsite
        finalWorkingHours = 8;
    }

    let finalPhoto = photoData;
    if (finalPhoto && finalPhoto.startsWith('data:')) {
        const ext = finalPhoto.includes('image/png') ? 'png' : (finalPhoto.includes('application/pdf') ? 'pdf' : 'jpg');
        const filename = `presensi/${today}_${employee.id}_${Date.now()}.${ext}`;
        finalPhoto = await uploadBase64ToStorage(finalPhoto, filename);
    }

    const newLog = {
        id: "log-" + Date.now(),
        employee_id: employee.id,
        name: employee.name,
        type: type,
        date: today,
        check_in_time: checkIn,
        check_out_time: finalCheckOut,
        status: status,
        detail: detail,
        working_hours: finalWorkingHours,
        photo_data: finalPhoto
    };

    let pushSuccess = false;
    if (supabaseClient) {
        try {
            const { error } = await supabaseClient.from('attendance_logs').insert([newLog]);
            if (!error) {
                pushSuccess = true;
            }
        } catch (e) {
            console.error("Gagal menyimpan ke Supabase:", e);
        }
    }

    attendanceLogs.unshift(newLog);
    localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));

    showToast("Presensi berhasil terkirim!", "success");
    syncUIState();
}

// Submit Daily Activity Journal
async function submitDailyJournal() {
    const date = document.getElementById("journal-date").value;
    const activity = document.getElementById("journal-activity").value.trim();
    const target = document.getElementById("journal-target").value.trim();
    const realization = document.getElementById("journal-realization").value.trim();
    const duration = parseFloat(document.getElementById("journal-duration").value);

    if (!date || !activity || !target || !realization || isNaN(duration)) {
        showToast("Harap isi semua kolom jurnal aktivitas!", "error");
        return;
    }

    const employee = getCurrentEmployee();
    const newJournal = {
        id: "jr-" + Date.now(),
        employee_id: employee.id,
        employee_name: employee.name,
        date: date,
        activity: activity,
        target: target,
        realization: realization,
        duration: duration,
        status: "Pending",
        approver_note: ""
    };

    let pushSuccess = false;
    if (supabaseClient) {
        try {
            const { error } = await supabaseClient.from('daily_journals').insert([newJournal]);
            if (!error) pushSuccess = true;
        } catch (e) {
            console.error("Gagal mengirim jurnal ke Supabase:", e);
        }
    }

    dailyJournals.unshift(newJournal);
    localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));

    // Reset inputs
    document.getElementById("journal-activity").value = "";
    document.getElementById("journal-target").value = "";
    document.getElementById("journal-realization").value = "";
    document.getElementById("journal-duration").value = "";

    showToast("Jurnal aktivitas berhasil dikirim! Menunggu persetujuan Carik/Lurah.", "success");
    syncUIState();
    renderPersonalJournals();
}

// Render Personal Journals List
function renderPersonalJournals() {
    const tbody = document.getElementById("personal-journal-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const userJournals = dailyJournals.filter(j => j.employee_id === currentEmployeeId);

    if (userJournals.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Belum ada laporan jurnal aktivitas.</td></tr>`;
        return;
    }

    userJournals.forEach(j => {
        let statusBadge = `<span class="badge badge-checkout">Pending</span>`;
        if (j.status === "Disetujui") statusBadge = `<span class="badge badge-wfh">Disetujui</span>`;
        if (j.status === "Ditolak") statusBadge = `<span class="badge badge-absen" style="background:rgba(239,68,68,0.15); color:#f87171; border-color:#f87171;">Ditolak</span>`;

        const titleNote = j.approver_note ? `title="Catatan: ${j.approver_note}"` : '';

        tbody.innerHTML += `
            <tr ${titleNote}>
                <td>${formatDateIndo(j.date)}</td>
                <td>${j.activity}</td>
                <td>${j.realization} / ${j.target}</td>
                <td>${j.duration} Jam</td>
                <td>${statusBadge}</td>
            </tr>
        `;
    });
}

// Refresh Admin Journals from Database (Auto-sync)
async function refreshAdminJournals() {
    if (!supabaseClient) {
        showToast("Koneksi database tidak tersedia.", "error");
        return;
    }

    const btn = document.querySelector("#admin-subtab-persetujuan .btn-secondary");
    if (btn) btn.textContent = "Menyinkronkan...";

    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const dateStr = thirtyDaysAgo.toLocaleDateString('en-CA');
        
        const { data, error } = await supabaseClient.from('daily_journals')
            .select('*')
            .gte('date', dateStr)
            .order('created_at', { ascending: false });

        if (!error && data) {
            dailyJournals = data;
            adminJournalsSynced = true;
            renderAdminApprovalList();
            showToast("Data jurnal berhasil diperbarui!", "success");
        } else {
            showToast("Gagal memperbarui data jurnal.", "error");
        }
    } catch (e) {
        console.error("Error refreshing journals:", e);
    } finally {
        if (btn) btn.textContent = "🔄 Segarkan Data";
    }
}

// Refresh Admin Logs (Auto-sync)
async function refreshAdminLogs() {
    if (!supabaseClient) {
        showToast("Koneksi database tidak tersedia.", "error");
        return;
    }

    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const dateStr = thirtyDaysAgo.toLocaleDateString('en-CA');
        
        const { data, error } = await supabaseClient.from('attendance_logs')
            .select('id, employee_id, name, date, check_in_time, check_out_time, status, detail, type, working_hours, created_at, photo_data')
            .gte('date', dateStr)
            .order('created_at', { ascending: false });

        if (!error && data) {
            attendanceLogs = data;
            adminDataSynced = true;
            localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));
            updateAdminStats();
            renderAdminLogs();
            renderDisciplineRanking();
            showToast("Data presensi berhasil diperbarui!", "success");
        } else {
            showToast("Gagal memperbarui data presensi.", "error");
        }
    } catch (e) {
        console.error("Error refreshing logs:", e);
    }
}

// Render Admin Journal Approvals Tab
function renderAdminApprovalList() {
    const tbody = document.getElementById("admin-approval-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const pendings = dailyJournals.filter(j => j.status === "Pending");

    if (pendings.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-secondary);">Tidak ada pengajuan jurnal pending.</td></tr>`;
        return;
    }

    pendings.forEach(j => {
        tbody.innerHTML += `
            <tr>
                <td><strong>${j.employee_name}</strong></td>
                <td>${formatDateIndo(j.date)}</td>
                <td>${j.activity}</td>
                <td>${j.target}</td>
                <td>${j.realization}</td>
                <td>${j.duration} Jam</td>
                <td>
                    <div style="display:flex; gap: 5px;">
                        <button class="btn btn-success" style="padding: 0.35rem 0.75rem; font-size: 0.75rem;" onclick="approveJournal('${j.id}')">Setujui</button>
                        <button class="btn btn-danger" style="padding: 0.35rem 0.75rem; font-size: 0.75rem;" onclick="rejectJournal('${j.id}')">Tolak</button>
                    </div>
                </td>
            </tr>
        `;
    });
}

async function approveJournal(id) {
    const index = dailyJournals.findIndex(j => j.id === id);
    if (index === -1) return;

    dailyJournals[index].status = "Disetujui";
    
    if (supabaseClient) {
        try {
            await supabaseClient.from('daily_journals').update({ status: "Disetujui" }).eq('id', id);
        } catch (e) { console.error(e); }
    }

    localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));
    showToast("Jurnal aktivitas disetujui!", "success");
    syncUIState();
    renderAdminApprovalList();
}

async function rejectJournal(id) {
    const note = prompt("Masukkan alasan penolakan:");
    const index = dailyJournals.findIndex(j => j.id === id);
    if (index === -1) return;

    dailyJournals[index].status = "Ditolak";
    dailyJournals[index].approver_note = note || "Ditolak atasan";

    if (supabaseClient) {
        try {
            await supabaseClient.from('daily_journals').update({ status: "Ditolak", approver_note: note || "Ditolak atasan" }).eq('id', id);
        } catch (e) { console.error(e); }
    }

    localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));
    showToast("Jurnal aktivitas ditolak.", "warning");
    syncUIState();
    renderAdminApprovalList();
}

// Bulk Approve All Pending Journals
async function approveAllJournals() {
    const pendings = dailyJournals.filter(j => j.status === "Pending");
    if (pendings.length === 0) {
        showToast("Tidak ada jurnal yang perlu disetujui.", "warning");
        return;
    }

    if (!confirm(`Apakah Anda yakin ingin menyetujui sekaligus ${pendings.length} jurnal?`)) return;

    const pendingIds = pendings.map(j => j.id);

    // Update local array
    pendings.forEach(j => j.status = "Disetujui");

    // Update Database
    if (supabaseClient) {
        try {
            await supabaseClient.from('daily_journals')
                .update({ status: "Disetujui" })
                .in('id', pendingIds);
        } catch (e) { console.error("Gagal bulk approve:", e); }
    }

    localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));
    showToast(`${pendings.length} jurnal berhasil disetujui!`, "success");
    syncUIState();
    renderAdminApprovalList();
}

// TPP/Tukin Calculator (Formula: Rp 1.500.000 max. Kehadiran 70%, Jurnal Kinerja 30%. Potongan keterlambatan Rp 25.000/hari)
function renderTukinCalculation() {
    const tbody = document.getElementById("admin-tukin-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const baseTukin = 1500000;

    employees.forEach(emp => {
        const empLogs = attendanceLogs.filter(l => l.employee_id === emp.id);
        const empJournals = dailyJournals.filter(j => j.employee_id === emp.id && j.status === "Disetujui");

        const presentDays = empLogs.filter(l => l.type === "WFO" || l.type === "WFH").length;
        const lateDays = empLogs.filter(l => l.status === "Terlambat").length;
        const totalDuration = empJournals.reduce((sum, j) => sum + (j.duration || 0), 0);

                // Calculate elapsed days
        const uniqueDates = new Set(attendanceLogs.filter(l => l.date).map(l => l.date));
        const totalWorkingDays = uniqueDates.size > 0 ? uniqueDates.size : 1;
        const attendanceRate = Math.min((presentDays / totalWorkingDays), 1);
        
        // Journal score (standard target 80 hours work/month)
        const journalRate = Math.min((totalDuration / 80), 1);

        // Calculations
        const attendanceComponent = baseTukin * 0.70 * attendanceRate;
        const journalComponent = baseTukin * 0.30 * journalRate;
        const lateDeduction = lateDays * 25000;

        const tukinClean = Math.max(Math.round(attendanceComponent + journalComponent - lateDeduction), 0);

        const extra = parseEmployeeExtra(emp);
        tbody.innerHTML += `
            <tr>
                <td><strong>${emp.name}</strong><br><small style="color:var(--text-secondary);">${extra.role}</small></td>
                <td>${presentDays} Hari</td>
                <td style="color: ${lateDays > 0 ? 'var(--danger)' : 'var(--text-secondary)'};">${lateDays} Hari</td>
                <td>${totalDuration} Jam</td>
                <td>${Math.round(attendanceRate * 100)}%</td>
                <td>${Math.round(journalRate * 100)}%</td>
                <td style="color: var(--success); font-weight:700;">Rp ${tukinClean.toLocaleString('id-ID')}</td>
            </tr>
        `;
    });
}

// Export Tukin to Excel
function exportTukinExcel() {
    if (employees.length === 0) {
        showToast("Tidak ada data pamong untuk diekspor!", "warning");
        return;
    }

    try {
        const baseTukin = 1500000;
        const excelData = employees.map((emp, index) => {
            const empLogs = attendanceLogs.filter(l => l.employee_id === emp.id);
            const empJournals = dailyJournals.filter(j => j.employee_id === emp.id && j.status === "Disetujui");

            const presentDays = empLogs.filter(l => l.type === "WFO" || l.type === "WFH").length;
            const lateDays = empLogs.filter(l => l.status === "Terlambat").length;
            const totalDuration = empJournals.reduce((sum, j) => sum + (j.duration || 0), 0);

                    
        const uniqueDates = new Set(attendanceLogs.filter(l => l.date).map(l => l.date));
        const totalWorkingDays = uniqueDates.size > 0 ? uniqueDates.size : 1;
        const attendanceRate = Math.min((presentDays / totalWorkingDays), 1);
            const journalRate = Math.min((totalDuration / 80), 1);

            const attendanceComponent = baseTukin * 0.70 * attendanceRate;
            const journalComponent = baseTukin * 0.30 * journalRate;
            const lateDeduction = lateDays * 25000;
            const tukinClean = Math.max(Math.round(attendanceComponent + journalComponent - lateDeduction), 0);

            const extra = parseEmployeeExtra(emp);
            return {
                "No": index + 1,
                "NIK": emp.nik,
                "Nama Pamong": emp.name,
                "Jabatan": extra.role,
                "Hari Hadir": presentDays,
                "Hari Terlambat": lateDays,
                "Total Jam Kerja Jurnal (Approved)": totalDuration,
                "Rasio Kehadiran (%)": Math.round(attendanceRate * 100),
                "Rasio Kinerja Jurnal (%)": Math.round(journalRate * 100),
                "Potongan Terlambat (Rp)": lateDeduction,
                "Rekomendasi Tukin Bersih (Rp)": tukinClean
            };
        });

        const worksheet = XLSX.utils.json_to_sheet(excelData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Perhitungan TPP Pamong");

        const widths = [5, 12, 25, 20, 12, 15, 30, 20, 20, 22, 25];
        worksheet["!cols"] = widths.map(w => ({ wch: w }));

        XLSX.writeFile(workbook, `Rekap_Tukin_Pamong_Kalidengen_${new Date().toLocaleDateString('en-CA')}.xlsx`);
        showToast("Laporan Excel Tukin berhasil diunduh!", "success");
    } catch (e) {
        console.error(e);
        showToast("Gagal mengekspor data TPP!", "error");
    }
}

// Sync UI States
function syncUIState() {
    checkTodayAttendanceState();
    renderPersonalLogs();
    updatePersonalStats();
    renderAdminLogs();
    updateAdminStats();
    renderPublicDashboard();
}

// Personal Logs Render
function renderPersonalLogs() {
    const tbody = document.getElementById("personal-history-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const userLogs = attendanceLogs.filter(l => l.employee_id === currentEmployeeId);

    if (userLogs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Belum ada riwayat presensi.</td></tr>`;
        return;
    }

    userLogs.forEach(log => {
        let typeBadge = `<span class="badge badge-wfo">WFO</span>`;
        if (log.type === "WFH") typeBadge = `<span class="badge badge-wfh">WFH</span>`;
        if (log.type === "ABSEN") typeBadge = `<span class="badge badge-absen">Izin</span>`;

        let statusClass = "stat-footer up";
        if (log.status === "Terlambat") statusClass = "stat-footer down";
        if (log.status === "Izin") statusClass = "stat-footer";

        tbody.innerHTML += `
            <tr>
                <td>${formatDateIndo(log.date)}</td>
                <td>${typeBadge}</td>
                <td>${log.check_in_time || '-'}</td>
                <td>${log.check_out_time || '<span class="badge badge-checkout">Belum</span>'}</td>
                <td><span class="${statusClass}">${log.status}</span></td>
            </tr>
        `;
    });
}

function updatePersonalStats() {
    const userLogs = attendanceLogs.filter(l => l.employee_id === currentEmployeeId);
    
    const presentDays = userLogs.filter(l => l.type === "WFO" || l.type === "WFH").length;
    const absentDays = userLogs.filter(l => l.type === "ABSEN").length;
    const totalDays = presentDays + absentDays;
    const rate = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 100;
    
    const rateEl = document.getElementById("stat-attendance-rate");
    const hoursEl = document.getElementById("stat-hours");
    const ontimeEl = document.getElementById("stat-ontime");

    if (rateEl) rateEl.textContent = `${rate}%`;

    const totalHours = userLogs.reduce((acc, log) => acc + (log.working_hours || 0), 0);
    if (hoursEl) hoursEl.textContent = `${totalHours.toFixed(1)}h`;

    const onTimeCount = userLogs.filter(l => l.status === "Tepat Waktu").length;
    if (ontimeEl) ontimeEl.textContent = onTimeCount;
}

// Load Staff Profile Detail
function loadProfileForm() {
    const current = getCurrentEmployee();
    const extra = parseEmployeeExtra(current);
    document.getElementById("profile-nik").value = current.nik || "BELUM DISKEMA";
    document.getElementById("profile-fullname").value = current.name;
    document.getElementById("profile-designation").value = extra.role;
    document.getElementById("profile-department").value = current.department || "Sekretariat";
    document.getElementById("profile-gender").value = extra.gender;
    document.getElementById("profile-phone").value = extra.phone;
    document.getElementById("profile-address").value = extra.address;
    document.getElementById("profile-privilege").value = extra.privilege;
    document.getElementById("profile-password").value = "";
    document.getElementById("profile-email").value = current.email || "";

    const preview = document.getElementById("profile-img-preview");
    preview.src = current.avatar_url || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=200";
}

function handlePhotoUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        document.getElementById("profile-img-preview").src = e.target.result;
    };
    reader.readAsDataURL(file);
}

// Save Staff Profile
async function saveStaffProfile() {
    const current = getCurrentEmployee();
    
    const updatedName = document.getElementById("profile-fullname").value.trim();
    const updatedRole = document.getElementById("profile-designation").value.trim();
    const updatedDept = document.getElementById("profile-department").value;
    const updatedGender = document.getElementById("profile-gender").value;
    const updatedPhone = document.getElementById("profile-phone").value.trim() || "-";
    const updatedAddress = document.getElementById("profile-address").value.trim() || "-";
    const updatedPrivilege = document.getElementById("profile-privilege").value || "user";
    const updatedPasswordInput = document.getElementById("profile-password").value;
    const updatedPassword = updatedPasswordInput.trim() !== "" ? updatedPasswordInput.trim() : (current.password || "password123");
    const updatedEmail = document.getElementById("profile-email").value.trim();
    const updatedAvatar = document.getElementById("profile-img-preview").src;

    if (!updatedName || !updatedRole) {
        showToast("Nama dan Jabatan wajib diisi!", "error");
        return;
    }

    const packedRole = packEmployeeExtra(updatedRole, updatedGender, updatedPhone, updatedAddress, updatedPrivilege);

    const updated = {
        ...current,
        name: updatedName,
        role: packedRole,
        department: updatedDept,
        email: updatedEmail,
        password: updatedPassword,
        avatar_url: updatedAvatar.startsWith("data:") ? updatedAvatar : current.avatar_url
    };

    let pushSuccess = false;
    if (supabaseClient) {
        try {
            const { error } = await supabaseClient.from('employees').upsert([updated]);
            if (!error) pushSuccess = true;
        } catch (e) {
            console.error("Gagal upsert karyawan ke Supabase:", e);
        }
    }

    const index = employees.findIndex(e => e.id === currentEmployeeId);
    employees[index] = updated;
    localStorage.setItem("apresi_employees", JSON.stringify(employees));

    document.getElementById("profile-password").value = "";
    showToast("Profil berhasil diperbarui!", "success");
    updateUserProfileUI();
    injectEmployeeSelector();
    renderPublicDashboard();
}

// Render Public Board Status Kehadiran Aparat
function renderPublicDashboard() {
    const grid = document.getElementById("public-aparat-grid");
    if (!grid) return;

    grid.innerHTML = "";

    const today = new Date().toLocaleDateString('en-CA');
    const todayLogs = attendanceLogs.filter(l => l.date === today);

    employees.forEach(emp => {
        const log = todayLogs.find(l => l.employee_id === emp.id);

        let statusText = "Belum Hadir";
        let statusClass = "badge-belum-glow";
        let detailHtml = `<p style="font-size: 0.75rem; color: var(--text-secondary);">Masuk: -</p>`;

        if (log) {
            if (log.type === "WFO") {
                statusText = log.check_out_time ? "Selesai Kerja" : "Di Kantor";
                statusClass = log.check_out_time ? "badge-wfo-glow" : "badge-wfo-glow";
                detailHtml = `
                    <p style="font-size: 0.75rem; color: var(--success); font-weight:600; margin-bottom: 2px;">Masuk: ${log.check_in_time} WIB</p>
                    ${log.check_out_time ? `<p style="font-size: 0.75rem; color: var(--primary); font-weight:600; margin-bottom: 2px;">Pulang: ${log.check_out_time} WIB</p>` : ''}
                    <p style="font-size: 0.7rem; color: var(--text-secondary); white-space:nowrap; text-overflow:ellipsis; overflow:hidden;">Status: ${log.status}</p>
                `;
            } else if (log.type === "WFH") {
                statusText = log.check_out_time ? "Selesai Kerja" : "Dinas Luar";
                statusClass = "badge-wfh-glow";
                const locMatch = log.detail.match(/Lokasi:\s*([^)]+)/);
                const locName = locMatch ? locMatch[1] : "Dinas Luar";
                detailHtml = `
                    <p style="font-size: 0.75rem; color: #818cf8; font-weight:600; margin-bottom: 2px;">Masuk: ${log.check_in_time} WIB</p>
                    ${log.check_out_time ? `<p style="font-size: 0.75rem; color: var(--primary); font-weight:600; margin-bottom: 2px;">Pulang: ${log.check_out_time} WIB</p>` : ''}
                    <p style="font-size: 0.7rem; color: var(--text-secondary); white-space:nowrap; text-overflow:ellipsis; overflow:hidden;" title="${locName}">Tempat: ${locName}</p>
                `;
            } else if (log.type === "ABSEN") {
                const reasonMatch = log.detail.match(/Izin:\s*([^(]+)/);
                const reason = reasonMatch ? reasonMatch[1].trim() : "Izin";
                statusText = `Izin (${reason})`;
                statusClass = "badge-absen-glow";
                detailHtml = `
                    <p style="font-size: 0.75rem; color: var(--warning); font-weight:600;">Status: Izin Kerja</p>
                    <p style="font-size: 0.7rem; color: var(--text-secondary); white-space:nowrap; text-overflow:ellipsis; overflow:hidden;">Detail: ${reason}</p>
                `;
            }
        }

        const avatarSrc = emp.avatar_url || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=60";
        const extra = parseEmployeeExtra(emp);
        
        grid.innerHTML += `
            <div class="aparat-card" onclick="selectActiveUserAndRedirect('${emp.id}')">
                <img src="${avatarSrc}" class="aparat-avatar" alt="${emp.name}">
                <div class="aparat-info">
                    <h3 class="aparat-name" title="${emp.name}">${emp.name}</h3>
                    <p class="aparat-role-text" title="${extra.role}">${extra.role} (${emp.department})</p>
                    <div style="margin-bottom: 5px;">
                        <span class="badge ${statusClass}" style="font-size:0.7rem; padding:0.15rem 0.5rem;">${statusText}</span>
                    </div>
                    ${detailHtml}
                </div>
            </div>
        `;
    });
}

// Admin Panel logs
function renderAdminLogs() {
    const tbody = document.getElementById("admin-logs-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const query = document.getElementById("search-employee").value.toLowerCase();
    const typeFilter = document.getElementById("filter-presence-type").value;

    const today = new Date().toLocaleDateString('en-CA');
    const logsToRender = adminDataSynced ? attendanceLogs : attendanceLogs.filter(l => l.date === today);

    const filtered = logsToRender.filter(log => {
        const matchName = log.name.toLowerCase().includes(query);
        const matchType = typeFilter === "ALL" || log.type === typeFilter;
        return matchName && matchType;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-secondary);">Tidak ada data presensi cocok.</td></tr>`;
        return;
    }

    filtered.forEach(log => {
        let typeBadge = `<span class="badge badge-wfo">WFO</span>`;
        if (log.type === "WFH") typeBadge = `<span class="badge badge-wfh">WFH</span>`;
        if (log.type === "ABSEN") typeBadge = `<span class="badge badge-absen">Izin</span>`;

        let statusClass = "stat-footer up";
        if (log.status === "Terlambat") statusClass = "stat-footer down";
        if (log.status === "Izin") statusClass = "stat-footer";

        const emp = employees.find(e => e.id === log.employee_id);
        
        let photoHtml = "";
        if (log.photo_data && log.photo_data.startsWith("data:application/pdf")) {
            photoHtml = `<a href="${log.photo_data}" target="_blank" style="display:inline-flex; align-items:center; justify-content:center; width:35px; height:35px; border-radius:50%; background:var(--primary); color:#fff; text-decoration:none; font-size:0.9rem;" title="Lihat Lampiran PDF">📄</a>`;
        } else {
            const avatarSrc = log.photo_data || (emp ? emp.avatar_url : "") || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=50";
            photoHtml = `<img src="${avatarSrc}" style="width: 35px; height: 35px; border-radius: 50%; object-fit: cover; border: 1px solid var(--card-border);">`;
        }

        tbody.innerHTML += `
            <tr>
                <td>${photoHtml}</td>
                <td><strong>${log.name}</strong></td>
                <td>${formatDateIndo(log.date)}</td>
                <td>${typeBadge}</td>
                <td>${log.check_in_time || '-'}</td>
                <td>${log.check_out_time || '-'}</td>
                <td style="font-size: 0.8rem; max-width: 250px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${log.detail}">${log.detail}</td>
                <td><span class="${statusClass}">${log.status}</span></td>
            </tr>
        `;
    });
}

function filterAdminLogs() {
    renderAdminLogs();
}

function updateAdminStats() {
    const totalEmpEl = document.getElementById("admin-total-emp");
    const totalWfoEl = document.getElementById("admin-total-wfo");
    const totalWfhEl = document.getElementById("admin-total-wfh");
    const totalAbsentEl = document.getElementById("admin-total-absent");

    if (totalEmpEl) totalEmpEl.textContent = employees.length;

    const today = new Date().toLocaleDateString('en-CA');
    const todayLogs = attendanceLogs.filter(l => l.date === today);

    const wfoCount = todayLogs.filter(l => l.type === "WFO").length;
    const wfhCount = todayLogs.filter(l => l.type === "WFH").length;
    const absentCount = todayLogs.filter(l => l.type === "ABSEN").length;

    if (totalWfoEl) totalWfoEl.textContent = wfoCount;
    if (totalWfhEl) totalWfhEl.textContent = wfhCount;
    if (totalAbsentEl) totalAbsentEl.textContent = absentCount;
}

// Register New Employee
async function registerNewEmployee() {
    const nikInput = document.getElementById("new-emp-nik");
    const nameInput = document.getElementById("new-emp-name");
    const roleInput = document.getElementById("new-emp-role");
    const deptInput = document.getElementById("new-emp-dept");
    const genderInput = document.getElementById("new-emp-gender");
    const phoneInput = document.getElementById("new-emp-phone");
    const addressInput = document.getElementById("new-emp-address");
    const privilegeInput = document.getElementById("new-emp-privilege");
    const passwordInput = document.getElementById("new-emp-password");

    const nik = nikInput.value.trim();
    const name = nameInput.value.trim();
    const role = roleInput.value.trim();
    const department = deptInput.value;
    const gender = genderInput.value;
    const phone = phoneInput.value.trim() || "-";
    const address = addressInput.value.trim() || "-";
    let privilege = privilegeInput.value;
    const password = passwordInput.value.trim() || "password123";

    // Strict Rule: Muh Masruri Mustofa must always be admin
    if (nik === "3401010808880002" || name.toLowerCase().includes("masruri")) {
        privilege = "admin";
    }

    if (!nik || !name || !role) {
        showToast("Harap lengkapi semua kolom!", "error");
        return;
    }

    const packedRole = packEmployeeExtra(role, gender, phone, address, privilege);

    if (editingEmployeeId !== null) {
        // Edit Mode
        const empIndex = employees.findIndex(e => e.id === editingEmployeeId);
        if (empIndex === -1) return;

        const updatedEmp = {
            ...employees[empIndex],
            nik: nik,
            name: name,
            role: packedRole,
            department: department,
            password: password,
            email: `${name.toLowerCase().replace(/\s+/g, '.')}@kalidengen.go.id`
        };

        if (supabaseClient) {
            try {
                await supabaseClient.from('employees').update({
                    nik: nik,
                    name: name,
                    role: packedRole,
                    department: department,
                    password: password,
                    email: updatedEmp.email
                }).eq('id', editingEmployeeId);
            } catch (e) {
                console.error("Gagal update pamong di Supabase:", e);
            }
        }

        employees[empIndex] = updatedEmp;
        localStorage.setItem("apresi_employees", JSON.stringify(employees));

        // Reset edit states
        editingEmployeeId = null;
        document.getElementById("new-employee-form-title").textContent = "Registrasi Pamong Baru";
        document.getElementById("new-employee-submit-btn").textContent = "Tambah Karyawan";
        showToast(`Data Pamong "${name}" berhasil diubah!`, "success");
    } else {
        // Insert Mode
        const newEmp = {
            id: "emp-" + Date.now(),
            nik: nik,
            name: name,
            role: packedRole,
            department: department,
            password: password,
            email: `${name.toLowerCase().replace(/\s+/g, '.')}@kalidengen.go.id`,
            avatar_url: ""
        };

        if (supabaseClient) {
            try {
                await supabaseClient.from('employees').insert([newEmp]);
            } catch (e) {
                console.error("Gagal daftar pamong baru di Supabase:", e);
            }
        }

        employees.push(newEmp);
        localStorage.setItem("apresi_employees", JSON.stringify(employees));
        showToast(`Pamong ${name} berhasil didaftarkan!`, "success");
    }

    // Reset Form Fields
    nikInput.value = "";
    nameInput.value = "";
    roleInput.value = "";
    phoneInput.value = "";
    addressInput.value = "";
    passwordInput.value = "";
    genderInput.selectedIndex = 0;
    privilegeInput.value = "user";
    privilegeInput.disabled = false;

    injectEmployeeSelector();
    updateAdminStats();
    renderPublicDashboard();
    renderAdminEmployeeManageList();
}

// Monthly attendance export: always fetch the selected month from Supabase,
// independent of the in-memory 30-day dashboard cache.
function getSelectedAttendancePeriod() {
    const input = document.getElementById("attendance-period");
    if (!input) throw new Error("Kontrol periode rekap tidak ditemukan.");

    // Default to the current local month when the control has not been initialized.
    if (!input.value) {
        const now = new Date();
        input.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    }

    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input.value);
    if (!match) throw new Error("Pilih bulan dan tahun rekap yang valid.");

    const year = Number(match[1]);
    const month = Number(match[2]);
    const startDate = `${match[1]}-${match[2]}-01`;
    const nextMonthDate = month === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

    return { year, month, startDate, nextMonthDate, label: `${monthNames[month - 1]} ${year}`, key: `${match[1]}-${match[2]}` };
}

async function fetchCompleteAttendanceMonth(period) {
    if (!supabaseClient) throw new Error("Koneksi database Supabase tidak tersedia. Ekspor dibatalkan.");

    const pageSize = 1000;
    let allRows = [];
    let from = 0;

    while (true) {
        const to = from + pageSize - 1;
        const { data, error, count } = await supabaseClient
            .from("attendance_logs")
            .select("id, employee_id, name, date, check_in_time, check_out_time, status, detail, type, working_hours, created_at, photo_data", { count: "exact" })
            .gte("date", period.startDate)
            .lt("date", period.nextMonthDate)
            .order("date", { ascending: true })
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to);

        if (error) throw error;
        const rows = Array.isArray(data) ? data : [];
        allRows = allRows.concat(rows);

        if (rows.length < pageSize) {
            if (typeof count === "number" && allRows.length !== count) {
                throw new Error(`Data belum lengkap: server menyatakan ${count} baris, tetapi ${allRows.length} baris berhasil diambil. Ekspor dibatalkan.`);
            }
            break;
        }
        from += pageSize;
    }

    // Defensive boundary check: never export rows outside the chosen month.
    const invalidRow = allRows.find(row => !row.date || row.date < period.startDate || row.date >= period.nextMonthDate);
    if (invalidRow) throw new Error("Query mengembalikan tanggal di luar periode. Ekspor dibatalkan.");

    return allRows;
}

function buildAttendanceExportRows(logs) {
    return logs.map((log, index) => {
        const emp = employees.find(e => e.id === log.employee_id);
        return {
            "No": index + 1,
            "NIK": emp ? emp.nik : "",
            "Nama Pamong": log.name || "",
            "Departemen/Bidang": emp ? emp.department : "",
            "Tanggal": formatDateIndo(log.date),
            "Tipe Presensi": log.type || "",
            "Jam Masuk": log.check_in_time || "",
            "Jam Keluar": log.check_out_time || "",
            "Status": log.status || "",
            "Durasi Kerja (Jam)": log.working_hours || 0,
            "Keterangan/Detail": log.detail || ""
        };
    });
}

function csvEscape(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
}

// SheetJS Excel Export
async function exportToExcel() {
    if (!isCurrentUserAdmin()) {
        showToast("Akses ditolak! Fitur hanya untuk Admin.", "error");
        return;
    }

    try {
        const period = getSelectedAttendancePeriod();
        showToast(`Mengambil seluruh data presensi ${period.label}...`, "info");
        const logs = await fetchCompleteAttendanceMonth(period);
        if (logs.length === 0) {
            showToast(`Tidak ada data presensi untuk ${period.label}.`, "warning");
            return;
        }
        if (typeof XLSX === "undefined") throw new Error("Pustaka Excel belum termuat.");

        const excelData = buildAttendanceExportRows(logs);
        const ws = XLSX.utils.aoa_to_sheet([
            ["PEMERINTAH KABUPATEN KULON PROGO"],
            ["KAPANEWON TEMON"],
            ["PEMERINTAH KALURAHAN KALIDENGEN"],
            ["Kalidengen I, Kalidengen, Temon, Kulon Progo, Kode Pos 55654, Telp. 08112642340"],
            ["Email: desakalidengen@gmail.com, Website: kalidengen-kulonprogo.desa.id"],
            [],
            ["REKAPITULASI KEHADIRAN PAMONG"],
            [`PERIODE: ${period.label.toUpperCase()}`],
            [`TANGGAL CETAK: ${formatDateIndo(new Date().toLocaleDateString('en-CA'))}`],
            []
        ]);
        XLSX.utils.sheet_add_json(ws, excelData, { origin: "A11" });
        ws["!cols"] = [5, 12, 25, 20, 15, 15, 12, 12, 12, 18, 35].map(w => ({ wch: w }));

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, ws, "Laporan Kehadiran");
        XLSX.writeFile(workbook, `Laporan_Kehadiran_Pamong_${period.key}.xlsx`);
        showToast(`Ekspor Excel ${period.label} berhasil (${logs.length} baris).`, "success");
    } catch (e) {
        console.error("Gagal mengekspor Excel:", e);
        showToast(`Gagal mengekspor Excel: ${e.message || "Kesalahan tidak diketahui"}`, "error");
    }
}

// CSV Export
async function exportToCSV() {
    if (!isCurrentUserAdmin()) {
        showToast("Akses ditolak! Fitur hanya untuk Admin.", "error");
        return;
    }

    try {
        const period = getSelectedAttendancePeriod();
        showToast(`Mengambil seluruh data presensi ${period.label}...`, "info");
        const logs = await fetchCompleteAttendanceMonth(period);
        if (logs.length === 0) {
            showToast(`Tidak ada data presensi untuk ${period.label}.`, "warning");
            return;
        }

        const headers = ["ID Karyawan", "Nama Karyawan", "Tanggal", "Tipe Presensi", "Check In", "Check Out", "Status", "Durasi Kerja (Jam)", "Detail"];
        const rows = logs.map(log => [
            log.employee_id, log.name, log.date, log.type,
            log.check_in_time, log.check_out_time, log.status,
            log.working_hours || 0, log.detail
        ].map(csvEscape).join(","));
        const csvContent = "\uFEFF" + [headers.map(csvEscape).join(","), ...rows].join("\r\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `rekap_presensi_${period.key}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showToast(`Ekspor CSV ${period.label} berhasil (${logs.length} baris).`, "success");
    } catch (e) {
        console.error("Gagal mengekspor CSV:", e);
        showToast(`Gagal mengekspor CSV: ${e.message || "Kesalahan tidak diketahui"}`, "error");
    }
}

// Notifications
function showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    
    let icon = ``;
    if (type === "success") icon = `✔️`;
    if (type === "error") icon = `❌`;
    if (type === "warning") icon = `⚠️`;

    toast.innerHTML = `<span>${icon} ${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = "toastIn 0.3s reverse forwards";
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Helpers
function formatDateIndo(dateStr) {
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    const date = new Date(dateStr);
    return date.toLocaleDateString('id-ID', options);
}

// Render Employee Management List inside Panel Admin
function renderAdminEmployeeManageList() {
    const tbody = document.getElementById("admin-employee-manage-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (employees.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Tidak ada data pamong.</td></tr>`;
        return;
    }

    employees.forEach(emp => {
        const extra = parseEmployeeExtra(emp);
        const isSelf = emp.id === currentEmployeeId;
        const deleteButton = isSelf 
            ? `<span style="font-size:0.75rem; color:var(--text-secondary); font-style:italic;">Sedang Aktif</span>`
            : `<button class="btn btn-danger" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: var(--danger);" onclick="deleteEmployee('${emp.id}')">Hapus</button>`;
        const editButton = `<button class="btn btn-primary" style="padding: 0.25rem 0.6rem; font-size: 0.75rem; background: #3b82f6; margin-right: 5px;" onclick="editEmployeeInline('${emp.id}')">Ubah</button>`;

        tbody.innerHTML += `
            <tr>
                <td><strong>${emp.name}</strong></td>
                <td>${emp.nik}</td>
                <td>${extra.role}</td>
                <td>${emp.department}</td>
                <td>
                    ${editButton}
                    ${deleteButton}
                </td>
            </tr>
        `;
    });
}

// Delete Employee Action
async function deleteEmployee(empId) {
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;

    if (empId === currentEmployeeId) {
        showToast("Anda tidak bisa menghapus akun yang sedang Anda gunakan!", "error");
        return;
    }

    const confirmDelete = confirm(`Apakah Anda yakin ingin menghapus pamong "${emp.name}"? Semua data presensi pamong ini juga akan terhapus dari sistem.`);
    if (!confirmDelete) return;

    // Delete from Supabase
    let deleteSuccess = false;
    if (supabaseClient) {
        try {
            // Delete logs first
            await supabaseClient.from('attendance_logs').delete().eq('employee_id', empId);
            // Delete journals
            await supabaseClient.from('daily_journals').delete().eq('employee_id', empId);
            // Delete employee record
            const { error } = await supabaseClient.from('employees').delete().eq('id', empId);
            if (!error) deleteSuccess = true;
        } catch (e) {
            console.error("Gagal menghapus pamong di Supabase:", e);
        }
    }

    // Filter local memory arrays
    employees = employees.filter(e => e.id !== empId);
    attendanceLogs = attendanceLogs.filter(l => l.employee_id !== empId);
    dailyJournals = dailyJournals.filter(j => j.employee_id !== empId);

    // Update LocalStorage
    localStorage.setItem("apresi_employees", JSON.stringify(employees));
    localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));
    localStorage.setItem("apresi_journals", JSON.stringify(dailyJournals));

    showToast(`Pamong "${emp.name}" berhasil dihapus dari sistem!`, "success");
    
    // Reset editing if the deleted employee was being edited
    if (editingEmployeeId === empId) {
        editingEmployeeId = null;
        document.getElementById("new-employee-form-title").textContent = "Registrasi Pamong Baru";
        document.getElementById("new-employee-submit-btn").textContent = "Tambah Karyawan";
    }

    // Refresh Dropdowns and Lists
    injectEmployeeSelector();
    updateAdminStats();
    renderPublicDashboard();
    renderAdminEmployeeManageList();
}

// Prefill form for inline employee editing
function editEmployeeInline(empId) {
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;

    editingEmployeeId = empId;
    const extra = parseEmployeeExtra(emp);

    // Fill form
    document.getElementById("new-emp-nik").value = emp.nik;
    document.getElementById("new-emp-name").value = emp.name;
    document.getElementById("new-emp-role").value = extra.role;
    document.getElementById("new-emp-dept").value = emp.department;
    document.getElementById("new-emp-gender").value = extra.gender;
    document.getElementById("new-emp-phone").value = extra.phone;
    document.getElementById("new-emp-address").value = extra.address;
    document.getElementById("new-emp-password").value = emp.password || "password123";
    
    const privilegeInput = document.getElementById("new-emp-privilege");
    privilegeInput.value = extra.privilege;
    
    // Strict Safety Rule: Do not allow demoting Muh Masruri Mustofa to ensure there is always 1 Admin.
    if (emp.nik === "3401010808880002" || emp.name.toLowerCase().includes("masruri")) {
        privilegeInput.disabled = true;
    } else {
        privilegeInput.disabled = false;
    }

    // Change Form Visual Mode to Edit
    document.getElementById("new-employee-form-title").textContent = "Ubah Data Pamong: " + emp.name;
    document.getElementById("new-employee-submit-btn").textContent = "Simpan Perubahan";
    document.getElementById("new-emp-nik").focus();

    showToast(`Mode edit diaktifkan untuk: ${emp.name}`, "info");
}

// Click on Public Board employee card to select user and redirect to employee area
async function selectActiveUserAndRedirect(empId) {
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;

    if (empId === currentEmployeeId) {
        switchView('employee');
        return;
    }

    pendingActiveUserId = empId;
    pendingRedirectView = 'employee';

    document.getElementById("pamong-password-title").textContent = `Konfirmasi Sandi: ${emp.name}`;
    document.getElementById("pamong-password-input").value = "";
    document.getElementById("pamong-password-modal").style.display = "flex";
    document.getElementById("pamong-password-input").focus();
}

// ============================================================
// ANALITIK & AI DASHBOARD
// ============================================================

let attendanceChartInstance = null;
let typeChartInstance = null;

function initAnalyticsDashboard() {
    populateChartEmpFilter();
    populateRankingMonthFilter();
    renderAttendanceChart();
    renderTypeChart();
    renderDisciplineRanking();
    generateAIInsight();
}

function populateChartEmpFilter() {
    const sel = document.getElementById("chart-emp-filter");
    if (!sel) return;
    const existing = sel.querySelectorAll("option:not([value='all'])");
    existing.forEach(o => o.remove());
    employees.forEach(emp => {
        const o = document.createElement("option");
        o.value = emp.id;
        o.textContent = emp.name;
        sel.appendChild(o);
    });
}

function populateRankingMonthFilter() {
    const sel = document.getElementById("ranking-month-filter");
    if (!sel) return;
    const existing = sel.querySelectorAll("option:not([value='all'])");
    existing.forEach(o => o.remove());

    const months = new Set(attendanceLogs.map(l => l.date ? l.date.substring(0, 7) : null).filter(Boolean));
    const sorted = [...months].sort().reverse();
    sorted.forEach(m => {
        const d = new Date(m + "-01");
        const label = d.toLocaleDateString('id-ID', { year: 'numeric', month: 'long' });
        const o = document.createElement("option");
        o.value = m;
        o.textContent = label;
        sel.appendChild(o);
    });
}

function renderAttendanceChart() {
    const sel = document.getElementById("chart-emp-filter");
    const empFilter = sel ? sel.value : "all";

    // Get last 6 months
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setDate(1);
        d.setMonth(d.getMonth() - i);
        months.push(d.toISOString().substring(0, 7));
    }

    const labels = months.map(m => {
        const d = new Date(m + "-01");
        return d.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
    });

    let datasets = [];
    const colors = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#f97316','#ec4899','#14b8a6','#84cc16'];

    if (empFilter === "all") {
        // Aggregate all employees
        const dataCounts = months.map(m => attendanceLogs.filter(l =>
            l.date && l.date.startsWith(m) && l.type !== "ABSEN"
        ).length);
        datasets = [{
            label: "Total Kehadiran",
            data: dataCounts,
            backgroundColor: 'rgba(99,102,241,0.25)',
            borderColor: '#6366f1',
            borderWidth: 2,
            tension: 0.4,
            fill: true,
            pointBackgroundColor: '#6366f1',
            pointRadius: 4
        }];
    } else {
        const emp = employees.find(e => e.id === empFilter);
        if (emp) {
            const dataCounts = months.map(m => attendanceLogs.filter(l =>
                l.employee_id === empFilter && l.date && l.date.startsWith(m) && l.type !== "ABSEN"
            ).length);
            datasets = [{
                label: emp.name,
                data: dataCounts,
                backgroundColor: 'rgba(99,102,241,0.25)',
                borderColor: '#6366f1',
                borderWidth: 2,
                tension: 0.4,
                fill: true,
                pointBackgroundColor: '#6366f1',
                pointRadius: 4
            }];
        }
    }

    const ctx = document.getElementById("attendance-chart");
    if (!ctx) return;

    if (attendanceChartInstance) {
        attendanceChartInstance.destroy();
        attendanceChartInstance = null;
    }

    attendanceChartInstance = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: '#cbd5e1', font: { size: 11 } } }
            },
            scales: {
                x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.05)' } },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#94a3b8', font: { size: 10 }, stepSize: 1 },
                    grid: { color: 'rgba(255,255,255,0.05)' }
                }
            }
        }
    });
}

function renderTypeChart() {
    const wfo = attendanceLogs.filter(l => l.type === "WFO").length;
    const wfh = attendanceLogs.filter(l => l.type === "WFH").length;
    const izin = attendanceLogs.filter(l => l.type === "ABSEN").length;

    const ctx = document.getElementById("type-chart");
    if (!ctx) return;

    if (typeChartInstance) {
        typeChartInstance.destroy();
        typeChartInstance = null;
    }

    typeChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['WFO (Kantor)', 'Dinas Luar (WFH)', 'Izin / Absen'],
            datasets: [{
                data: [wfo, wfh, izin],
                backgroundColor: ['#6366f1', '#10b981', '#f59e0b'],
                borderColor: 'rgba(255,255,255,0.05)',
                borderWidth: 2,
                hoverOffset: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: '#cbd5e1', font: { size: 10 }, padding: 12, boxWidth: 12 }
                }
            }
        }
    });
}

function renderDisciplineRanking() {
    const sel = document.getElementById("ranking-month-filter");
    const monthFilter = sel ? sel.value : "all";
    const tbody = document.getElementById("ranking-table-body");
    if (!tbody) return;

    // Calculate total working days in the selected period (approx)
    let logsToProcess = attendanceLogs;
    if (!adminDataSynced) {
        const today = new Date().toLocaleDateString('en-CA');
        logsToProcess = attendanceLogs.filter(l => l.date === today);
    }

    const filteredLogs = monthFilter === "all"
        ? logsToProcess
        : logsToProcess.filter(l => l.date && l.date.startsWith(monthFilter));

    const uniqueDates = new Set(filteredLogs.map(l => l.date));
    const totalWorkingDays = uniqueDates.size > 0 ? uniqueDates.size : 1;

    const rankData = employees.map(emp => {
        const empLogs = filteredLogs.filter(l => l.employee_id === emp.id);
        const extra = parseEmployeeExtra(emp);

        const hadir = empLogs.filter(l => l.type !== "ABSEN").length;
        const terlambat = empLogs.filter(l => l.status === "Terlambat").length;
        const izin = empLogs.filter(l => l.type === "ABSEN").length;
        const alpha = Math.max(0, totalWorkingDays - hadir - izin);
        const pctHadir = totalWorkingDays > 0 ? Math.min(100, Math.round((hadir / totalWorkingDays) * 100)) : 0;

        // Discipline score: attendance% x 0.7 + bonus for zero tardiness
        const terlambatPenalty = Math.min(terlambat * 2, 20);
        const score = Math.max(0, Math.round(pctHadir * 0.7 - terlambatPenalty + (terlambat === 0 && hadir > 0 ? 10 : 0)));

        return { emp, extra, hadir, terlambat, izin, alpha, pctHadir, score };
    }).sort((a, b) => b.score - a.score);

    const rankBadge = (rank) => {
        if (rank === 1) return `<span style="font-size:1.3rem;">🥇</span>`;
        if (rank === 2) return `<span style="font-size:1.3rem;">🥈</span>`;
        if (rank === 3) return `<span style="font-size:1.3rem;">🥉</span>`;
        return `<span style="color:var(--text-secondary); font-weight:600;">${rank}</span>`;
    };

    const statusBadge = (score, alpha) => {
        if (alpha > 3) return `<span class="badge badge-absen">Perlu Perhatian</span>`;
        if (score >= 60) return `<span class="badge badge-hadir">Sangat Disiplin</span>`;
        if (score >= 40) return `<span class="badge" style="background:rgba(245,158,11,0.15);color:#fbbf24;border-color:#fbbf24;">Cukup</span>`;
        return `<span class="badge badge-absen">Kurang Disiplin</span>`;
    };

    tbody.innerHTML = rankData.map((r, idx) => `
        <tr>
            <td style="text-align:center;">${rankBadge(idx + 1)}</td>
            <td><strong>${r.emp.name}</strong></td>
            <td style="color:var(--text-secondary); font-size:0.82rem;">${r.extra.role || '-'}</td>
            <td><span class="badge badge-hadir">${r.hadir}</span></td>
            <td><span class="badge" style="background:rgba(245,158,11,0.15);color:#fbbf24;border-color:#fbbf24;">${r.terlambat}</span></td>
            <td><span class="badge" style="background:rgba(99,102,241,0.15);color:#818cf8;border-color:#818cf8;">${r.izin}</span></td>
            <td><span class="badge badge-absen">${r.alpha}</span></td>
            <td>
                <div style="display:flex;align-items:center;gap:0.5rem;">
                    <div style="flex:1;height:6px;background:rgba(255,255,255,0.1);border-radius:3px;overflow:hidden;">
                        <div style="width:${r.pctHadir}%;height:100%;background:${r.pctHadir>=80?'#10b981':r.pctHadir>=60?'#f59e0b':'#ef4444'};border-radius:3px;transition:width 0.5s;"></div>
                    </div>
                    <span style="font-size:0.8rem;font-weight:600;">${r.pctHadir}%</span>
                </div>
            </td>
            <td><strong style="color:${r.score>=60?'#10b981':r.score>=40?'#f59e0b':'#ef4444'};">${r.score}</strong></td>
            <td>${statusBadge(r.score, r.alpha)}</td>
        </tr>
    `).join('');
}

function generateAIInsight() {
    const now = new Date();
    const thisMonth = now.toISOString().substring(0, 7);
    let monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

    let logsToProcess = attendanceLogs;
    if (!adminDataSynced) {
        const today = new Date().toLocaleDateString('en-CA');
        logsToProcess = attendanceLogs.filter(l => l.date === today);
        monthName = "Hari Ini"; // Adjust text so it makes sense
    }

    const monthLogs = logsToProcess.filter(l => l.date && l.date.startsWith(thisMonth));
    const totalLogs = monthLogs.length;
    const hadirLogs = monthLogs.filter(l => l.type !== "ABSEN");
    const terlambatLogs = monthLogs.filter(l => l.status === "Terlambat");
    const izinLogs = monthLogs.filter(l => l.type === "ABSEN");

    // Find most late employee
    const lateCounts = {};
    terlambatLogs.forEach(l => {
        const emp = employees.find(e => e.id === l.employee_id);
        if (emp) lateCounts[emp.name] = (lateCounts[emp.name] || 0) + 1;
    });
    const mostLate = Object.entries(lateCounts).sort((a, b) => b[1] - a[1])[0];

    // Find most punctual employee (hadir, no late)
    const punctualData = employees.map(emp => {
        const empM = monthLogs.filter(l => l.employee_id === emp.id);
        const hadir = empM.filter(l => l.type !== "ABSEN").length;
        const late = empM.filter(l => l.status === "Terlambat").length;
        return { name: emp.name, hadir, late };
    }).filter(d => d.hadir > 0).sort((a, b) => a.late - b.late || b.hadir - a.hadir);

    // Day of week most absences
    const dayCount = {};
    monthLogs.forEach(l => {
        if (l.date) {
            const day = new Date(l.date).toLocaleDateString('id-ID', { weekday: 'long' });
            dayCount[day] = (dayCount[day] || 0) + 1;
        }
    });
    const mostActiveDay = Object.entries(dayCount).sort((a, b) => b[1] - a[1])[0];

    // Rate
    const uniqueDates = new Set(monthLogs.map(l => l.date));
    const daysCount = uniqueDates.size > 0 ? uniqueDates.size : 1;
    const totalPossible = employees.length * daysCount;
    const attendanceRate = totalPossible > 0 ? Math.round((hadirLogs.length / totalPossible) * 100) : 0;
    const lateRate = hadirLogs.length > 0 ? Math.round((terlambatLogs.length / hadirLogs.length) * 100) : 0;

    // Update panels
    const summaryEl = document.getElementById("ai-summary");
    const warningEl = document.getElementById("ai-warning");
    const praiseEl = document.getElementById("ai-praise");
    const recEl = document.getElementById("ai-recommendation");

    if (!summaryEl) return;

    if (totalLogs === 0) {
        const msg = `<em style="color:var(--text-secondary);">Belum ada data presensi ${monthName}. Mulai lakukan presensi untuk melihat analisis.</em>`;
        summaryEl.innerHTML = msg;
        warningEl.innerHTML = msg;
        praiseEl.innerHTML = msg;
        recEl.innerHTML = msg;
        return;
    }

    summaryEl.innerHTML = `
        Bulan <strong>${monthName}</strong>: tercatat <strong>${hadirLogs.length}</strong> kehadiran dari ${employees.length} aparatur.
        Tingkat kehadiran rata-rata <strong>${attendanceRate}%</strong>.
        Terdapat <strong>${terlambatLogs.length}</strong> keterlambatan dan <strong>${izinLogs.length}</strong> izin.
        ${mostActiveDay ? `Hari paling banyak kehadiran: <strong>${mostActiveDay[0]}</strong>.` : ''}
    `;

    warningEl.innerHTML = mostLate
        ? `<strong>${mostLate[0]}</strong> mencatat keterlambatan terbanyak bulan ini sebanyak <strong>${mostLate[1]}x</strong>.
           ${lateRate > 20 ? `Tingkat keterlambatan cukup tinggi (${lateRate}%). Perlu evaluasi.` : ''}`
        : `<span style="color:#34d399;">✅ Tidak ada aparatur dengan keterlambatan berulang bulan ini. Sangat baik!</span>`;

    praiseEl.innerHTML = punctualData.length > 0
        ? `<strong>${punctualData[0].name}</strong> menjadi aparatur paling disiplin bulan ini dengan 
           <strong>${punctualData[0].hadir} hari</strong> kehadiran dan <strong>${punctualData[0].late} keterlambatan</strong>.
           🎉 Pertahankan kedisiplinan ini!`
        : `<em>Belum cukup data untuk menentukan aparatur paling disiplin.</em>`;

    const recs = [];
    if (lateRate > 15) recs.push("⏰ Lakukan briefing pagi untuk meningkatkan kedisiplinan jam masuk.");
    if (izinLogs.length > employees.length * 2) recs.push("📋 Tingkatnya izin perlu dievaluasi. Pastikan surat keterangan lengkap.");
    if (attendanceRate < 80) recs.push("📊 Tingkat kehadiran di bawah 80%. Pertimbangkan evaluasi kebijakan kehadiran.");
    if (recs.length === 0) recs.push("✅ Kondisi kehadiran aparatur bulan ini sangat baik. Pertahankan disiplin kerja!");

    recEl.innerHTML = recs.join("<br>");

    // === AI INSIGHT JURNAL KINERJA ===
    const jSummary = document.getElementById("ai-journal-summary");
    const jPraise = document.getElementById("ai-journal-praise");
    const jWarning = document.getElementById("ai-journal-warning");
    
    if (jSummary) {
        let journalsToProcess = dailyJournals;
        if (!adminJournalsSynced) {
            const today = new Date().toLocaleDateString('en-CA');
            journalsToProcess = dailyJournals.filter(j => j.date === today);
        }

        const monthJournals = journalsToProcess.filter(j => j.date && j.date.startsWith(thisMonth) && j.status === 'Disetujui');
        let totalMinutes = 0;
        const empJournalStats = {};
        
        employees.forEach(emp => {
            if (parseEmployeeExtra(emp).privilege !== 'admin') empJournalStats[emp.name] = { count: 0, minutes: 0 };
        });

        monthJournals.forEach(j => {
            totalMinutes += parseInt(j.duration) || 0;
            if (empJournalStats[j.employee_name]) {
                empJournalStats[j.employee_name].count++;
                empJournalStats[j.employee_name].minutes += parseInt(j.duration) || 0;
            }
        });

        const totalHours = Math.round(totalMinutes / 60);
        
        if (monthJournals.length === 0) {
            const emptyMsg = `<em style="color:var(--text-secondary);">Belum ada jurnal yang disetujui bulan ini.</em>`;
            jSummary.innerHTML = emptyMsg; jPraise.innerHTML = emptyMsg; jWarning.innerHTML = emptyMsg;
        } else {
            jSummary.innerHTML = `Bulan <strong>${monthName}</strong>: Tercatat <strong>${monthJournals.length}</strong> kegiatan yang telah disetujui dengan total durasi kerja <strong>${totalHours} Jam</strong>.`;
            
            const sortedProd = Object.entries(empJournalStats).sort((a,b) => b[1].minutes - a[1].minutes);
            const topEmp = sortedProd[0];
            if (topEmp && topEmp[1].count > 0) {
                jPraise.innerHTML = `<strong>${topEmp[0]}</strong> adalah pamong terproduktif dengan <strong>${topEmp[1].count}</strong> kegiatan (${Math.round(topEmp[1].minutes/60)} Jam kerja tercatat).`;
            } else {
                jPraise.innerHTML = `<em style="color:var(--text-secondary);">Data belum cukup.</em>`;
            }

            const zeroEmp = sortedProd.filter(x => x[1].count === 0);
            if (zeroEmp.length > 0) {
                const names = zeroEmp.map(x => x[0]).join(", ");
                jWarning.innerHTML = `⚠️ Terdapat <strong>${zeroEmp.length} pamong</strong> yang belum memiliki jurnal disetujui sama sekali: <span style="color:var(--text-secondary);">${names}</span>.`;
            } else {
                jWarning.innerHTML = `<span style="color:#34d399;">✅ Seluruh pamong telah tertib melaporkan minimal 1 jurnal kinerja.</span>`;
            }
        }
    }
}

// Cleanup Old Photos
async function cleanupOldPhotos() {
    if (!isCurrentUserAdmin()) return;

    if (!confirm("Yakin ingin menghapus semua data foto yang usianya lebih dari 30 hari? Proses ini tidak bisa dibatalkan.")) {
        return;
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 30);
    const cutoffStr = cutoffDate.toLocaleDateString('en-CA');

    // Find logs in memory
    const targetLogs = attendanceLogs.filter(l => l.date < cutoffStr && l.photo_data && l.photo_data.length > 50);

    if (targetLogs.length === 0) {
        showToast("Tidak ada foto lama (> 30 hari) yang perlu dibersihkan.", "success");
        return;
    }

    showToast(`Memproses penghapusan ${targetLogs.length} foto lama...`, "warning");

    let successCount = 0;
    if (supabaseClient) {
        for (const log of targetLogs) {
            try {
                const { error } = await supabaseClient.from('attendance_logs').update({ photo_data: "" }).eq('id', log.id);
                if (!error) {
                    log.photo_data = ""; // Update locally
                    successCount++;
                }
            } catch(e) {
                console.error("Gagal hapus foto:", e);
            }
        }
    }

    localStorage.setItem("apresi_logs", JSON.stringify(attendanceLogs));
    
    if (successCount > 0) {
        showToast(`✅ Berhasil menghapus ${successCount} data foto lama! Database lebih lega.`, "success");
    } else {
        showToast("Gagal menghapus foto, pastikan koneksi internet stabil.", "error");
    }
}



// Export Personal Journal to Excel
function exportPersonalJournalToExcel() {
    if (!currentEmployeeId) return;
    const emp = getCurrentEmployee();
    const d = new Date();
    const currentMonthStr = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0');
    
    // Filter only current user's journals for the current month
    const myJournals = dailyJournals.filter(j => j.employee_id === currentEmployeeId && j.date.startsWith(currentMonthStr));
    
    if (myJournals.length === 0) {
        showToast("Tidak ada data jurnal aktivitas di bulan ini untuk dicetak.", "warning");
        return;
    }
    
    // Sort by date
    myJournals.sort((a,b) => new Date(a.date) - new Date(b.date));
    
    const dataToExport = myJournals.map(j => ({
        "Tanggal": j.date,
        "Aktivitas Kerja": j.activity,
        "Target": j.target || "-",
        "Realisasi": j.realization || "-",
        "Durasi (Menit)": j.duration || "-",
        "Status": j.status
    }));
    
    // Add title rows
    const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][d.getMonth()];
    
    const ws2 = XLSX.utils.aoa_to_sheet([
        ["PEMERINTAH KABUPATEN KULON PROGO"],
        ["KAPANEWON TEMON"],
        ["PEMERINTAH KALURAHAN KALIDENGEN"],
        ["Kalidengen I, Kalidengen, Temon, Kulon Progo, Kode Pos 55654, Telp. 08112642340"],
        ["Email: desakalidengen@gmail.com, Website: kalidengen-kulonprogo.desa.id"],
        [],
        ["BUKU JURNAL AKTIVITAS HARIAN PAMONG"],
        [],
        ["Nama Pamong:", emp.name],
        ["Jabatan:", emp.department],
        ["Periode:", `${namaBulan.toUpperCase()} ${d.getFullYear()}`],
        []
    ]);
    XLSX.utils.sheet_add_json(ws2, dataToExport, { origin: "A13" });
    
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws2, "Jurnal Harian");
    
    XLSX.writeFile(wb, `Jurnal_Aktivitas_${emp.name.replace(/\s+/g, '_')}_${namaBulan}_${d.getFullYear()}.xlsx`);
}


// ==========================================
// MODUL JURNAL V2 (BETA - LOCAL DEMO)
// ==========================================

const ENABLE_JURNAL_V2 = true;

const MASTER_MATRIKS_DUMMY = [
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya pencermatan tata naskah surat sebelum dibubuhkan paraf dan/atau tanda tangan (contoh: pencermatan Surat Keputusan sebelum diparaf/tanda tangan).",
        "target_tahunan": 16,
        "satuan": "Surat/dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 4.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 16.0,
        "jumlah_kolom": 16.0,
        "is_fraction": true,
        "master_kinerja_id": "effea197-abb0-4118-93b2-b0244bbc64f7",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya koordinasi dalam rangka inventarisasi arsip, surat, dan lain-lain. (contoh: koordinasi penyimpanan arsip kepada pamong kalurahan)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "96b77425-b662-4c6f-a7bc-a3ef202753e9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya koordinasi dalam penataan administrasi pamong kalurahan (contoh: koordinasi kepada pamong terkait dengan pengisian laporan kinerja, penyusunan dokumen-dokumen kelengkapan BLT DD, dll)",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "43a36a03-f762-4250-b967-f236a4bf4d46",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksanannya koordinasi dalam rangka penyedian sarana dan prasarana kalurahan (contoh: koordinasi kepada kaur panata laksana sarta pangripta untuk membeli sapu, merencanakan di kegiatan APBDES untuk dianggarakan belanja seragam)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "b1bec4ef-c241-4a67-b93a-a427b808b880",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya koordinasi pelaksanaan Musyawarah, Pertemuan, Rapat, dll. (contoh: Koordinasi Pelaksaan Muskal, Musrenbang, Rakor, dll)",
        "target_tahunan": 24,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 6.0,
            "10": 6.0,
            "11": 6.0,
            "12": 6.0
        },
        "monthly_sum_calculated": 24.0,
        "jumlah_kolom": 24.0,
        "is_fraction": false,
        "master_kinerja_id": "0db5074a-051e-4d2d-85de-c7c6071ca52d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya koordinasi pelaksanaan inventarisasi aset kalurahan (contoh: koordinasi kepada Palapa untuk melaksanakan kegiatan inventarisasi aset Kalurahan Janten)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "8947a5a4-daa4-4354-a9f7-ce5e186cd54d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksana koordinasi fasilitasi pelayanan umum (contoh: Koordinasi kepada Kaur Palapa untuk melaksanakan pelayanan menggunakan SID)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "65728e40-9772-45ae-8c2e-3de26a0869c8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya pembubuhan paraf dalam SPJ dan/atau SPP kegiatan dan memberikan koreksi apabila ditemukan ketidaksesuaian. (contoh: paraf pada SPP siltap Pamong)",
        "target_tahunan": 32,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 8.0,
            "10": 8.0,
            "11": 8.0,
            "12": 8.0
        },
        "monthly_sum_calculated": 32.0,
        "jumlah_kolom": 32.0,
        "is_fraction": false,
        "master_kinerja_id": "d1656c8b-e64d-4adf-8e1d-afa868551c94",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksananya koordinasi penganggaran dari berbagai sumber dan kegiatan kasi dan/atau kaur. (contoh: menghitung prosentase prioritas wajib yang harus dipenuhi pada tiap penganggaran dan kegiatan-kegiatan lainnya)",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 0.0,
            "11": 4.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "e86b797a-c089-43db-81e0-22ad9e497ab3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pengoordinasian administrasi Pemerintahan\nKalurahan",
        "output_indikator": "Terlaksanannya koordinasi pelaksanaan pembuatan proposal usulan Dana Keistimewaan dan Musyawarah/pertemuan lain terkait dengan Usulan Dana Keistimewaan. (contoh: koordinasi pembuatan proposa papan nama)",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "475497d8-4981-4b13-a8fb-c7bcb5bb0d34",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Koordinasi, pengendalian dan evaluasi terhadap perencanaan dan pelaksanaan kegiatan Pemerintah Kalurahan.",
        "output_indikator": "Terlaksananya koordinasi pengendalian dan evaluasi kegiatan Kasi dan/atau kaur. (contoh: koordinasi kegiatan siltap segera dibuat kelengkapan supaya dapat segera cair, kegiatan musyawarah kalurahan supaya sesuai dengan agenda waktu dalam perundang-undangan yang berlaku)",
        "target_tahunan": 16,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 4.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 16.0,
        "jumlah_kolom": 16.0,
        "is_fraction": false,
        "master_kinerja_id": "58e407df-e37e-4b5d-aeb0-371e469501b0",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan pengelolaan keuangan.",
        "output_indikator": "Terlaksananya koordinasi penyusunan dan pelaksanaan kebijakan anggaran pendapatan dan belanja kalurahan (Koordinasi pelaksanaan kegiatan sinkronisasi dengan sumber dana)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 0.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "c653fcd5-ff9e-410b-a700-8f110c22d033",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan pengelolaan keuangan.",
        "output_indikator": "Terlaksananya koordinasi penyusunan Peraturan Lurah Penjabaran APB Kalurahan dan/atau perubahan Penjabaran APB Kalurahan, dalam rangka singkronisasi antara kebutuhan dan anggaran. (contoh: koordinasi terkait dengan perubahan kegiatan dan sumber dana perubahan tersebut berasal dari kegiatan apa)",
        "target_tahunan": 3,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": false,
        "master_kinerja_id": "924892cc-83b6-4975-83df-f88d5629f8c4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan pengelolaan keuangan.",
        "output_indikator": "Terlaksananya koordinasi penyusunan Pertanggungjawaban pelaksanaan anggaran pendapatan dan belanja kalurahan. (contoh: koordinasi kegiatan penyusunan laporan laporan akhir tahun, LPPD, dan LKPD)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "500256f1-116a-421c-b271-30e98489b567",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan pengelolaan keuangan.",
        "output_indikator": "Terlaksananya Tugas Pamong Kalurahan Lain yang menjalankan tugas Pelaksana Pengelolaan Keuangan Kalurahan (PPKK) (contoh: koordinasi agenda kegiatan masing-masing kasi dan/atau kaur sesuai dengan RAB)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "8f73fa10-5dc9-418e-b9dc-f8deff6674cc",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan pengelolaan keuangan.",
        "output_indikator": "Terlaksananya verifikasi terhadap Dokumen Pelaksanaan Anggaran (DPA), Dokumen Pelaksanaan Perubahan Anggaran (DPPA), Dokumen Pelaksanaan Anggaran Lanjutan (DPAL), Rencana Anggaran Kas Kalurahan (RAK Kalurahan), Surat Perintah Pembayaran (SPP) dan bukti penerimaan dan pengeluaran anggaran pendapatan dan belanja kalurahan.",
        "target_tahunan": 24,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 6.0,
            "10": 6.0,
            "11": 6.0,
            "12": 6.0
        },
        "monthly_sum_calculated": 24.0,
        "jumlah_kolom": 24.0,
        "is_fraction": false,
        "master_kinerja_id": "a64a1abe-d5d2-451a-9fc6-e730e4b6006a",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "output_indikator": "Terlaksanannya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "e40b08bd-7a77-49fe-8a3a-fc205afb78f2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 8,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "abecc6c1-17ee-4f5a-9d1b-b429dbb237d2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam TPK Penyusun RKP Kalurahan)",
        "target_tahunan": 1,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "baed031c-839a-463d-ba65-c83ded28fdaf",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 4,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "65fc1f33-9e9a-4e59-ab4a-a6b6c0cb85eb",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran surat/dokumen berdasarkan tugas yang diberikan oleh Lurah.",
        "target_tahunan": 2,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "119375a4-3469-44fc-875e-df2fae124bd3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 8,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "36441b66-a7e3-4b77-b702-31b60e8ea196",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Padukuhan (Musduk)",
        "target_tahunan": 0,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "eb951970-a004-4a5d-8357-46f96a4f0ad9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 0,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "9ea71731-4905-4bbc-be3f-d6aa2a4a5692",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 0,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "ee7ecfa3-e48b-4be2-9f17-a4d3aec3a7a4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini dan melaporakan hasil pelaksanaannya kepada lurah.",
        "target_tahunan": 4,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "0983f8df-0c46-4e0c-b62b-e050d7db8d66",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "CARIK",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Penulisan Informasi/berita tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "d7672d7a-f54b-490c-a795-369bee4fa442",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan sosial kemasyarakatan",
        "output_indikator": "Terlaksananya penyuluhan dan motivasi di dalam forum pertemuan terhadap pelaksanaan hak dan kewajiban masyarakat. (contoh: penyampaian informasi tentang gaya hidup sehat, pelayanan di kalurahan, pajak, gotong royong dll)",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 4.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "fbccaf47-9277-41af-9cb5-fe8ca332852e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan sosial kemasyarakatan",
        "output_indikator": "Tersusunnya Rencana Anggaran Biaya (RAB) dalam perencanaan kegiatan tahun berikutnya maupun Perubahan APBKAL di tahun berjalan.",
        "target_tahunan": 8,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 0.0,
            "11": 4.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "db82aa30-e1d1-4b04-b191-a01a7e9ce850",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan sosial kemasyarakatan",
        "output_indikator": "Kehadiran di kegiatan latihan, pementasan atau kegiatan latihan serta memberikan motivasi maupun informasi berkaitan dengan kegiatan kebudayaan kepada kelompok tersebut. (contoh: menghadiri kegiatan latihan Sholawat, Ketoprak, hadroh, dll kemudian memberikan informasi mengenai informasi/regulasi terbaru tentang prosedur pengajuan proposal dalam rangka pengembangan kegiatan tersebut",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "54dff852-f183-4ca3-be6f-70160386cc7c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Penyuluhan dan motivasi di bidang keagamaan, ketenagakerjaan, pemberdayaan perempuan, perlindungan anak, keluarga berencana, pendidikan, kesehatan, pemuda, olahraga, karang taruna dan penanggulangan kemiskinan",
        "output_indikator": "Terlaksananya penyampaian Informasi ke Masyarakat dalam sebuah forum pertemuan terkait dengan bidang keagamaan, ketenagakerjaan, pemberdayaan perempuan, perlindungan anak, keluarga berencana, Pendidikan, kesehatan, pemuda, olahraga, karangtaruna dan penanggulangan kemiskinan. (contoh: Menghadiri pertemuan Kegiatan Posyandu, Kader, IP3M/PAUD, dll., kemudian menyampaikan informasi terkait tata cara/prosedur pengajuan BPJS PBI",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "506926ce-31f9-45e8-a012-e158f43bc080",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Kegiatan urusan keistimewaan bidang kebudayaan",
        "output_indikator": "Terlaksananya pendampingan terkait pelaksanaan kegiatan kebudayaan yang ada di kalurahan (contoh: Menghadiri latihan kegiatan Merti Padukuhan, Wiwitan, Puputan, Tingkepan, dll., sehingga mengetahui terkait dengan eksistensi kegiatan tersebut yang dapat digunakan sebagai dasar perencanaan kegiatan di APBKAL maupun kegiatan dari dinas terkait)",
        "target_tahunan": 5,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "f6febe4f-2161-4aa0-8124-7f64d8e7f5b9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Penyelenggaraan PAUD/TK/TPA/TKA/TPQ/Madrasah Non-Formal Milik Kalurahan Janten*",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "42338965-7ea0-4ed3-90b4-5972c5b1129d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Penyelenggaraan Posyandu*",
        "target_tahunan": 12,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 3.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 12.0,
        "jumlah_kolom": 12.0,
        "is_fraction": false,
        "master_kinerja_id": "250e210d-be0b-4b89-8465-1e44b0a8ddca",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Penyuluhan dan Pelatihan Bidang Kesehatan*",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "5b13e335-b8d8-48db-94cb-bfd016fa889c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Menghadiri pertemuan Rutin PKK",
        "target_tahunan": 4,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "2535444c-836b-4c6c-9859-d27adfdea09d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Menghadiri pertemuan Rutin Karangtaruna",
        "target_tahunan": 4,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "ea762af3-f607-448b-ade5-72df61d73e2f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Menghadiri pertemuan Kader Posyandu",
        "target_tahunan": 4,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "36397e20-fcca-4e42-95ee-69df2508a013",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Penyaluran Honor Rois",
        "target_tahunan": 4,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "b0655e15-eaa4-4df4-8e83-60b93d0d3ff8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Program Beasiswa",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "62e71ec1-b71f-4989-a9ff-92a28a2cddbf",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Monev Beasiswa",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "45fd3016-43ec-497f-8547-acbbf0ca5d12",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Keadaan Mendesak (Penyaluran BLT)*",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "888840cf-1a03-4cf3-b2aa-f7e2239da338",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelayanan sesuai bidang tugasnya",
        "output_indikator": "Terlaksananya pelayanan kepada warga masyarakat terkait dengan pernikahan. (contoh: Melayani konsultasi warga tentang tata cara/prosedur persyaratan-persyaratan pernikahan, izin melaksanakan Pengajian  lainnya)",
        "target_tahunan": 8,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 8.0,
        "jumlah_kolom": 8.0,
        "is_fraction": false,
        "master_kinerja_id": "04b60774-5d8e-4331-9a7f-8bdf44e186da",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Pelayanan sesuai bidang tugasnya",
        "output_indikator": "Terlaksananya pelayanan warga masyarakat terkait dengan bidang keagamaan, budaya, olahraga, karangtaruna, social, keluarga, pendidikan, pemberdayaan perempuan, perlindungan anak, dll. (contoh: Melayani konsultasi kelompok-kelompok budaya, olahraga, keagamaan, dll terkait tata cara/prosedur izin kegiatan, pengajuan proposal, dll)",
        "target_tahunan": 4,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "eefdc15f-3557-43c4-a604-fae1f4256ea5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib. (contoh: Mencari salinan landasan hukum tentang Posyandu, PAUD dll)",
        "target_tahunan": 2,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "eb11d9f5-4df1-4b4b-a79d-23d6515d174f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai Kepemilikan Jaminan kesehatan masyarakat",
        "target_tahunan": 2,
        "satuan": "Bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "54e786c2-fc90-4fc2-8afb-61c6cc06c051",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan kepada Lurah sesuai dengan bidang tugasnya (contoh: Menyampaikan laporan secara lisan tertulis kepada Lurah tentang sosial kemasyarakatan, keagaman, kesehatan dan kebudayaan misalnya pelaksanaan PMT, Tracing kesehatan , pemantuan jentik dll)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "c6d682da-5376-43c4-b356-8bfa499ac679",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "output_indikator": "Terlaksananya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil (contoh: Memberikan saran dan pertimbangan mengenai kebijakan pelaksanaan merti kalurahan, hari jadi kalurahan, kegiatan peringatan HUT RI, dll)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "bf691cb8-fad8-447a-92c2-3aa8fd63c433",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "98127651-dee3-4895-9088-9b74e0ad9b09",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam TPK Kegiatan Posyandu)",
        "target_tahunan": 2,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "74294a30-c36c-4262-bdd0-9ee5a0e8adab",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 10,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "6b1d0f92-18c7-4d36-85f8-1f870a112eb4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran surat/dokumen berdasarkan tugas yang diberikan oleh Lurah.",
        "target_tahunan": 1,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "c84daf33-bfaa-4f6f-b8ed-672f55f48bf9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "078ce808-3b8d-4416-bdcf-1289e0b7df1b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan dan mengajukan SPP dan SPJ kegiatan kepada bendahara maksimal 5 hari kerja setelah kegiatan selesai dilaksanakan.",
        "target_tahunan": 30,
        "satuan": "SPP",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 8.0,
            "10": 7.0,
            "11": 7.0,
            "12": 8.0
        },
        "monthly_sum_calculated": 30.0,
        "jumlah_kolom": 30.0,
        "is_fraction": true,
        "master_kinerja_id": "82d74cad-a0f7-4cd7-834e-d07dd410f250",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 2,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "405288ab-0eba-45b9-883c-e69ae7e1b7e6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti pertemuan di Padukuhan dan atau Musduk",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "6598a855-e010-409a-86b9-6ae5085bc8fc",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "7b6c5c07-b655-4ee8-ab17-17fe53609760",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "9cc4cb1f-c983-402b-8fb2-61c83f61d2fe",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya sambutan wakil keluarga atau sebutan lain dalam upacara pernikahan, lamaran, lelayu, dll . (contoh: sambutan wakil keluarga upacara pemberangkatan jenazah)",
        "target_tahunan": 5,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "8ad200b7-9bd4-43b3-a146-af01a72e3138",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini.",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "de992996-4daa-425d-a1da-70ec667e9fb3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "d3becf26-b395-45a7-b375-7cba91c27a8c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "KAMITUWA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Penulisan Informasi/berita tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya.",
        "target_tahunan": 5,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "bc03ca79-c87c-41fb-9cea-c4f1d33d84c3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Tersusunnya Rencana Anggaran Biaya (RAB) dalam perencanaan kegiatan tahun berikutnya maupun Perubahan APBKAL di tahun berjalan.",
        "target_tahunan": 2,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "b1f40efe-cb08-4799-bd51-1667f5690d89",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku Kas Umum",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "15aa8cd4-b355-4f66-b470-f2621c62ee73",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku Kas Tunai",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "19bb092a-56e2-4fd5-851c-bbe0b281ebda",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku bantu Bank",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "30ccf390-50d1-4518-8b30-1f9bfd4f6c22",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku bantu Pajak",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "80c4f004-72da-4a64-acdd-bbc65a1924ef",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku bantu Kegiatan",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "6a008742-432a-4612-b7a4-a029c459dc23",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat Buku Penutupan Kas",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "4f7d636b-fa64-4b75-b6fe-000be7032919",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Berkoordinasi bersama carik dan pamong melakukan Penyusunan Dokumen Keuangan Kalurahan (misal: memberi masukan terkait laporan keuangan sehingga menjadi dasar penyusunan APB Kalurahan/APB Kalurahan Perubahan/LPJ APB Kalurahan, dll)*",
        "target_tahunan": 5,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 3.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "0988f8ca-d894-40b2-be3b-4fdeb05234b1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Tersalurnya Siltap tujangan Pamong dan BPK",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "0c18ad60-3603-424c-b5b9-3aef32c48e00",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Melakukan Pemotongan Pajak, input biling, menyetorkan dan mencatatkan pada aplikasi siskeudes  Paling lambat 5 hari bulan berikutnya",
        "target_tahunan": 15,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 4.0,
            "11": 4.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 15.0,
        "jumlah_kolom": 15.0,
        "is_fraction": true,
        "master_kinerja_id": "f4e55702-4ab0-4995-bb4e-3db0139b252d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Mengajukan permohonan pencairan Alokasi Dana desa (ADD)",
        "target_tahunan": 4,
        "satuan": "Bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "87fc25bd-ae9b-46c7-a39d-03f89490a728",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Membuat rencana pencairan, melakukan transaksi dan membukukan pada aplikasi siskeudes",
        "target_tahunan": 32,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 8.0,
            "10": 8.0,
            "11": 8.0,
            "12": 8.0
        },
        "monthly_sum_calculated": 32.0,
        "jumlah_kolom": 32.0,
        "is_fraction": false,
        "master_kinerja_id": "b8781124-a9d2-4b0f-ba43-8a754860cfb6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan keuangan.",
        "output_indikator": "Melakukan  transaksi dengan menggunakan aplikasi smartdesaku",
        "target_tahunan": 10,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 2.0,
            "11": 2.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "6b710588-1cf7-4baf-8d38-3c44fee4a03f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Menyusun laporan pertanggungjawaban realisasi pelaksanaan anggaran pendapatan dan belanja kalurahan",
        "output_indikator": "Membuat laporan realisasi bulanan",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "a29148df-47e7-4677-81dd-56e3e93036ab",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Menyusun laporan pertanggungjawaban realisasi pelaksanaan anggaran pendapatan dan belanja kalurahan",
        "output_indikator": "Membuat laporan realisasi semester II",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "7a6fea11-5633-42df-b691-5f77225bc504",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Menyusun laporan pertanggungjawaban realisasi pelaksanaan anggaran pendapatan dan belanja kalurahan",
        "output_indikator": "Membuat Laporan realisasi akhir tahun",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "33e46fbb-8ed0-4c42-a65e-7d94698c42e5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melakukan penatausahaan keuangan yang meliputi menerima menyimpan, menyetorkan/membayar, menatausahakan dan mempertanggungjawabkan penerimaan pendapatan Kalurahan dan pengeluaran dalam rangka pelaksanaan anggaran pendapatan dan belanja kalurahan",
        "output_indikator": "Menerima, Menyetorkan  dan melakukakan pencatatan pendapatan kalurahan pada aplikasi siskeudes",
        "target_tahunan": 2,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "80b753f3-32e3-4791-ad69-9304e713213d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib. (contoh: Pencarian Permendesa tentang Prioritas Penggunaan Dana Desa dll  kemudian mererapkan  sekaligus mengarsipkannya dengan tertib)",
        "target_tahunan": 6,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 6.0,
        "jumlah_kolom": 6.0,
        "is_fraction": true,
        "master_kinerja_id": "a469f59c-e60b-48d4-9b98-3904d6b1bd0d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan kepada Lurah sesuai dengan bidang tugasnya. (contoh: Menyampaikan laporan terkait dengan hasil presentasi/desk rancangan APBKAL, perubahan, dll)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "da1c1d6c-c1a1-4a35-bf27-ea49a5140e9f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "output_indikator": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "target_tahunan": 6,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 6.0,
        "jumlah_kolom": 6.0,
        "is_fraction": false,
        "master_kinerja_id": "4ec58b59-b8ee-42b8-a19c-b79114974f53",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "c751192b-aa9f-4996-b8d4-1e51d4e4640c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam Tim Penyusunan Rencana Kerja Pemerintah Kalurahan)",
        "target_tahunan": 1,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "0cfd1b18-4321-4d9c-8c26-831a00fe61a8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 20,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": true,
        "master_kinerja_id": "91add502-88ab-4685-a5c6-f8521bbfb656",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "1c04bf78-e7a3-476e-bb89-80485e8b3299",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 2.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "edebe049-98e4-47a6-91b5-ccca056e666c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Padukuhan dan atau pertemuan lainnya di tigka padukuhan (Musduk)",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "8a9aa823-89fa-45af-9e33-05b4f329b0e2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "1ac82413-8ff5-43de-9ce7-834992889ee0",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "0d6c76ce-2316-4b21-8f1a-756d84fd3fe5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini.",
        "target_tahunan": 3,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 2.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": false,
        "master_kinerja_id": "4b88f5a5-086e-4fe0-8461-bf22718f7739",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DANARTA",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "378bebf2-e538-4bc2-8880-58a4b68220f5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Tersusunnya Rencana Anggaran Biaya (RAB) dalam perencanaan kegiatan tahun berikutnya maupun Perubahan APBKAL di tahun berjalan.",
        "target_tahunan": 12,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 4.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 12.0,
        "jumlah_kolom": 12.0,
        "is_fraction": false,
        "master_kinerja_id": "5b0e2b34-07d9-4625-a44b-f926dc89a4d5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan",
        "target_tahunan": 25,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 6.0,
            "10": 6.0,
            "11": 6.0,
            "12": 7.0
        },
        "monthly_sum_calculated": 25.0,
        "jumlah_kolom": 25.0,
        "is_fraction": false,
        "master_kinerja_id": "acb12e93-2916-4f9b-8534-f9c0fee23483",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Pemantauan terhadap Pemanfaatan  Lumbung pangan Kalurahan dan melaporkan kepada lurah baik lisan maupun tertulis",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "b1937b2b-241a-45a8-a93f-9a135494e2be",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Terlaksananya Monitoring dan Evaluasi terhadap Bantuan dan atau pembanguan yang telah dilaksanakan (Misal Perbaikan Atap TKK PKK, Perkerasan Jalan, Bantuan alat-alat pembuatan pupuk dsb ) dan melaporkan kepada lurah baik lisan maupun tertulis",
        "target_tahunan": 10,
        "satuan": "Kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 2.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "1f5ae988-49d7-402d-8f55-90c6ef671943",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Terlaksananya sosialisasi, motivasi dan peningkatan kapasitas masyarakat di bidang ekonomi dan lingkungan hidup. (contoh: penyampaian informasi di dalam forum pertemuan tentang program pembanguanan di desa)",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "c8729c4c-7fbb-4c61-a185-f3bee08ca5ac",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Terlaksananya pendataan dan pengelolaan profil kalurahan di Web/Aplikasi Prodeskel, sinkal dan IDM(Profil Desa/Kelurahan)",
        "target_tahunan": 3,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": true,
        "master_kinerja_id": "d1618618-d1e4-45c0-b947-ec4918fcfe02",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "menginisiasi, mengkoordinasi dan atau menghadiri pertemuan lembaga (misal P3A Kelompok Tani, Gapoktan, KWT dll)",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "143ede68-69a5-4315-ba55-254784772e45",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Terlaksananya penyebarluasan informasi rencana tata ruang pada satuan ruang strategis (contoh: menyampaikan di forum pertemuan terkait dengan informasi Tanah Keprabon dan/atau bukan Keprabon di daerah kulon progo sesuai dengan ketentuan yang berlaku)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "df07fd63-a35e-4336-996a-f26f3dde80a6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pembangunan dan kemakmuran",
        "output_indikator": "Mengkoordinasi, memantau, memastikan dan atau ikut serta dalam penyusunan Rencana Definitif Kebutuhan Kelompok (RDKK)",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "1a8e9c53-1fea-4ddf-bbfe-9d23ba877825",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Informasi Publik Desa baik melalui media online maupun offline (Misal Banner APKal, Realisasi APBkal dll)",
        "target_tahunan": 3,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": false,
        "master_kinerja_id": "d15a0992-d743-42b7-b307-db674f25a304",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Pembangunan/Rehabilitasi/Peningkatan Perkerasan Jalan Desa",
        "target_tahunan": 2,
        "satuan": "Bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 2.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "bfe312d3-5d02-4f6e-93ca-56eade3edc1a",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksananya Pembangunan Jaringan Pengairan",
        "target_tahunan": 2,
        "satuan": "Bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "d34b9e21-2ca1-4b7d-9654-81605d422026",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksanaya Pengisian Direktur Bumkal",
        "target_tahunan": 2,
        "satuan": "Bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 2.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "3397e825-baa3-4b6d-acf8-dd90278e8637",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelaksanaan Kegiatan Anggaran",
        "output_indikator": "Terlaksanaya Bimtek/Pelatihan  Pengelolaan Bumkal",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "092b0918-2420-4a3b-b503-7095019b56d6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Pelayanan Sesuai bidang Tugasnya",
        "output_indikator": "Terlaksananya pelayanan kepada warga masyarakat terkait dengan bidang tugasnya. (contoh: Melayani konsultasi warga tentang tata cara/prosedur persyaratan-persyaratan pengajuan IMB, SKU dll)",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "dfa27802-cef1-4aa7-b72d-f894e3101d7b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib. (contoh: Mencari salinan Perbup Nomor 16 Tahun 2020 tentang Tata Cara Pelaksanaan Kegiatan Pengadaan Barang/Jasa di Kalurahan, kemudian mempelajari, menerapkan dan mengarsipkannya dengan tertib sehingga siap disajikan apabila sewaktu-waktu dibutuhkan)",
        "target_tahunan": 2,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "cdbe39b9-824f-44f3-af51-e9a6ccfe60d5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan Pembanguan per titik kegiatan dan Melaporan kepada lurah melalui Panata Laksana sarta Pangripta tentang hasil pembangunan) kemudian mengarsipkan",
        "target_tahunan": 4,
        "satuan": "Laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "bcd3a46e-a098-4c3b-8ea3-5bcf907acb71",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Membuat, mengisi dan mengarsipkan Buku administrasi Pemangunan (Buku Rencana Pembangunan, Buku Kegiatan Pembangunan, Buku Inventaris dan Buku Kader Pembangunan )",
        "target_tahunan": 3,
        "satuan": "Buku",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": true,
        "master_kinerja_id": "ba2bcbb3-637a-4479-bf4a-3992dc0b2ce3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya Laporan Kepada lurah tentang kegiatan yang diikuti (Misal : Hasil rapat, kelompoktani, gapotan, musyawarah musim tanam kemudian mempublikasikan kepada masayarakat baik secara tertulis maupun melalui forum pertemuan",
        "target_tahunan": 4,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": false,
        "master_kinerja_id": "0ad5efe7-ab12-4851-9966-beff4881b980",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "output_indikator": "Terlaksananya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "9412c466-efb1-472d-a753-daf5a65b04e4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 10,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "16db54ba-0d5e-407a-a6e6-7d8043a6aa74",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam Tim Penyusun RKP Kalurahan)",
        "target_tahunan": 2,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "98d4fd9a-5382-4b03-9825-fe8e7409ac34",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran surat/dokumen berdasarkan tugas yang diberikan oleh Lurah.",
        "target_tahunan": 2,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "c2adcff0-c7bc-4e41-a88e-49e508d2acb9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "d90abad0-6907-4b27-9df9-b44051124773",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan dan mengajukan SPP dan SPJ kegiatan kepada bendahara maksimal 5 hari kerja setelah kegiatan selesai dilaksanakan.",
        "target_tahunan": 10,
        "satuan": "spp",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "116bb248-e732-4a27-a09a-81adcece7fe3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 10,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 3.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "1ab56b22-1218-47fe-b717-32b1e5d7cb1a",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Pertemuan Tingkat Padukuhan dan atau Musyawarah Padukuhan (Musduk)",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "7fa34e13-0407-4e98-abfa-7da1d71e17e7",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "19c4d358-059c-46d9-9eda-9c1f97771b72",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang) baik tingkat Kalurahan maupun Kapanewon",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "6d9d2a7f-9a93-4fae-9574-1e39609fce3e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 2.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "b5082dd5-96c5-40cd-9fc7-f91806981da8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "df11e1fa-a768-4197-8c0c-b43768c6aa41",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "ULU-ULU",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Penulisan Informasi/berita/artikel tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya.",
        "target_tahunan": 5,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "d5befbef-7468-4cb2-a6c2-e57a361183b1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Tersusunnya Rencana Anggaran Biaya (RAB) dalam perencanaan kegiatan tahun berikutnya maupun Perubahan APBKAL di tahun berjalan.",
        "target_tahunan": 5,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 0.0,
            "11": 2.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "361b63cb-e4e4-4c07-9e49-cfc754a2a9c2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya evaluasi manajemen tata praja pemerintahan (evaluasi terhadap pelayanan dan kearsipan)",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "4d538c0e-28cd-468c-baa5-59e471021505",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya penyusun rancangan produk regulasi. (contoh: Menyusun rancangan Peraturan Kaluran, Peraturan Lurah, Surat Keputusan, dll kemudian di sampaikan kepada carik untuk diverifikasi)",
        "target_tahunan": 5,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "02a8f62d-4f6e-496a-92d1-44cf59c0d84c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksanannya pengendalian dan evaluasi kegiatan pembinaan ketentraman dan ketertiban dan melaporkannya kepada lurah. (contoh: Ikut dalam kegiatan penyelesaian permasalahan sosial di masyarakat)",
        "target_tahunan": 10,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "c51c0aee-f6e5-4a6a-a05a-e7217547aaf9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya Kegiatan Pembinaan terhadap Linmas, Forum Jagawarga",
        "target_tahunan": 1,
        "satuan": null,
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "c2baee83-6f4e-438f-866d-d7199cc9ba9b",
        "data_quality_status": "NEEDS_REVIEW"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya kegiatan Upaya Perlindungan Masyarakat (Misal kegiatan yang dilakukakan linmas, Forum jaga warga. ikut dalam pengamanan terhadap kegiatan keramaian di desa",
        "target_tahunan": 5,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "44c807dc-adef-4a56-b3cf-1a2b58578ece",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya Monitoring kegiatan siskamling",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "b3c46da9-7bda-4b80-8d4c-ef4eba18003f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksanannya koordinasi Pencegahan dan atau penanggulangan bencana. (contoh: Hadir dan aktif berkoordinasi dengan pihak terkait saat terjadi bencana banjir, kebakaran, pohon tumbang)",
        "target_tahunan": 9,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 9.0,
        "jumlah_kolom": 9.0,
        "is_fraction": false,
        "master_kinerja_id": "6593df82-888a-4a81-8144-4794ca6ebb1d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Updating data kependudukan",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "e185c651-5642-408f-8ff7-1b9ac618fae2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan kegiatan pemerintahan dan keamanan",
        "output_indikator": "Terlaksananya pengarsipan peta kalurahan yang ada dengan tertib.(Baik Hardcopy maupun Aplikasi/Digital)",
        "target_tahunan": 5,
        "satuan": "Peta",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "7d855223-4321-4544-93f6-57da01c3c090",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Kegiatan urusan Keistimewaan bidang pertanahan",
        "output_indikator": "Terlaksanannya update pencatatan dan Inventaris terkait dengan Pemanfaatan dan Pengelolaan Tanah Kalurahan sebagai Dasar dalam Penyusunan Peraturan Kalurahan tentang Pengelolaan Kekayaan Kalurahan. (contoh: daftar tanah kalurahan beserta  pemanfaatannya)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "561a7180-cb9c-4388-8b31-a42864723f30",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Kegiatan urusan Keistimewaan bidang pertanahan",
        "output_indikator": "Terlaksanannya pengadministrasian tanah kalurahan dan pemanfaatannya serta penyusunan Peraturan Kalurahan terkait dengan tanah kalurahan termasuk fasilitasi permohonan izin gubernur.",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "d8e2ba68-571d-4060-844b-fcdd29b3a436",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "664ffd3a-8712-40a9-ba34-196a3fbe6b34",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terpenuhinya Kebutuhan Operasional Kantor BPK",
        "target_tahunan": 1,
        "satuan": "Kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "6b84fadc-5d87-43c1-bf26-81d24128d748",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terlaksannya kegiatan RT RW",
        "target_tahunan": 20,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 5.0,
            "11": 5.0,
            "12": 6.0
        },
        "monthly_sum_calculated": 19.0,
        "jumlah_kolom": 19.0,
        "is_fraction": false,
        "master_kinerja_id": "7648a69a-3ec3-406d-85df-69c4abf761ed",
        "data_quality_status": "NEEDS_REVIEW"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terlaksananya kegiatan Updating Aplikasi Prodeskel, IDM dan Sinkal",
        "target_tahunan": 3,
        "satuan": "Kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": false,
        "master_kinerja_id": "816f495c-ffd3-4234-9997-b8c3d5f6181a",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Tersusunnya Perjanjian Kinerja Lurah, Laporan Kinarja dan Survei Kepuasan Masyarakat",
        "target_tahunan": 3,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": false,
        "master_kinerja_id": "126fa6ea-0bd2-4fc1-bd8b-66016dcea12f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Tersusunya Laporan Penyelenggaraan Pemerintah Kalurahan (LPPK)",
        "target_tahunan": 1,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "6f79dac7-a4d8-4e42-8753-bec946780500",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terlaksananya pengembangan Sistem Informasi Kalurahan",
        "target_tahunan": 2,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "de486978-07d5-4dc4-bbca-75a6f1f39568",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan kegiatan anggaran",
        "output_indikator": "Terlaksananya Pelatihan/Sosialisasi Penanggulangan Bencana",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "f42dbc0a-4e2d-4eca-bde4-96c870e54de8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelayanan sesuai bidang tugasnya",
        "output_indikator": "Terlaksanannya pelayanan bidang Kependudukan, dan ijin keramaian dll)",
        "target_tahunan": 16,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 4.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 16.0,
        "jumlah_kolom": 16.0,
        "is_fraction": false,
        "master_kinerja_id": "ae48708f-221e-4493-8def-15731156cfa0",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelayanan sesuai bidang tugasnya",
        "output_indikator": "Terlaksananya fasilitasi Pelaksanaan Klarifikasi Pertanahan dan urusan pertanahan lainnya. (contoh: turun waris, hibah, konsolidasi tanah, dll)",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "12328477-55aa-40fc-8fdb-0d8be88a36cb",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelayanan sesuai bidang tugasnya",
        "output_indikator": "Pelayanan lain sesuai bidang tugasnya selain yang sudah tercantum dalam output kegiatan di atas.",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "7b278608-fa7d-4703-9126-28dee1d45b96",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib.(contoh: Pencarian Pergub Nomor 34 Tahun 2017  kemudian mererapkan dalam pengelolaan dan pemanfaatan tanah kalurahan sekaligus mengarsip)",
        "target_tahunan": 5,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "9a121ec3-8328-4e3f-82b4-0c65d3c9dd61",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan kepada Lurah sesuai dengan bidang tugasnya. (contoh: Menyampaikan laporan baik secara tertulis maupun lisan kepada Lurah setelah melaksanakan penyelesaian permasalahan social yang terjadi di masyarakat)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "2dde9f8f-f1d7-4a05-bf51-0e51e29f91d5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "output_indikator": "Terlaksanannya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "9a7d07bf-7d6d-4764-ba03-3ae5fd170a3e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "0fdb71bc-f7db-4c8f-9d2c-de3ca38f35f2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam TPK Kegiatan Sistem Informasi Kalurahan)",
        "target_tahunan": 1,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "614859dd-ff18-410e-a603-6fb4b9787a0c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 9,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 2.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 9.0,
        "jumlah_kolom": 9.0,
        "is_fraction": true,
        "master_kinerja_id": "20383112-75d1-400e-a26a-b3b322f8ea00",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran surat/dokumen berdasarkan tugas yang diberikan oleh Lurah.",
        "target_tahunan": 1,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "1c55b42e-b3af-4d12-9338-d658cf7f5b96",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 2,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "a0c5efab-82f9-4b21-902b-e470f8cd0ad4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan dan mengajukan SPP dan SPJ kegiatan kepada bendahara maksimal 5 hari kerja setelah kegiatan selesai dilaksanakan.",
        "target_tahunan": 10,
        "satuan": "SPP",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 3.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "d44ea5a1-3810-49e9-8689-b978d6597619",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "89d35f44-62b5-4e13-95ae-b3988c91e6cb",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Padukuhan dan atau pertemuan lainnya tingkat padukuhan (Musduk)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "5d18da65-285b-4f48-87ba-880ddc40b6f1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "1096e5ee-73a2-4152-8025-92d3f614d496",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "b295fef4-97ca-4d4f-994c-a1ed23610dc4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini dan melaporakan hasil pelaksanaannya kepada lurah.",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "d16ac37a-95da-417d-ad41-6718e2b86238",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Penulisan Informasi/berita tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya.",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "3ccdfbef-07c3-41fb-8d9e-ecc57a00d9b2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "terlaksananya rapat koordinasi dan atau evaluasi PBB dan melaporkan hasilnya kepada lurah",
        "target_tahunan": 5,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "c6d7ba37-30b5-4d6b-aed6-a185c722c57b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "JAGABAYA",
        "rencana_kegiatan": "Pelaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "8ba062e9-ccac-47dd-bd0d-68d52b0ad0ca",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksanannya pencermatan dan pembuatan surat sesuai tata naskah yang berlaku baik manual maupun melalui aplikasi persyuratan (contoh: membuat surat undangan, surat pengantar pengiriman Peraturan Kalurahan kepada Panewu Pengasih)",
        "target_tahunan": 10,
        "satuan": "surat/dok.",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "d7038328-6d9b-4606-9934-ba489e70f5fd",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya register surat masuk, baik secara langsung/offline maupun melalui SID/suratku/elektronik), menyampiakan kepada lurah dan atau lainnya serta menyampaikan disposisi surat",
        "target_tahunan": 20,
        "satuan": "surat/dok.",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": true,
        "master_kinerja_id": "04075a8d-a76a-446c-a2fd-f24c256136d9",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya registrasi surat keluar baik secara langsung/offline maupun melalui SID/suratku/elektronik) dan mengkoordinasi pendistribusianya (contoh: Penulisan nomor pada buku agenda surat keluar kepada Dinas PMD Dalduk dan KB",
        "target_tahunan": 20,
        "satuan": "surat/dok.",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": true,
        "master_kinerja_id": "d0bdab73-4a70-4e38-8399-4e037db5c500",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksana register ekspedisi (contoh: Penulisan di buku ekspedisi Surat Dinas kepada Kapanewon Pengasih)",
        "target_tahunan": 5,
        "satuan": "register",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "4c6b0fa1-3c43-4049-9e34-5cd95c0da343",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya penulisan agenda kegiatan di papan jadwal agenda kegiatan dalam aplikasi online maupan media offline",
        "target_tahunan": 5,
        "satuan": "agenda",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "d8ee97da-5dc7-4de0-9b99-d8bb762ebf07",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya penyiapan rapat (contoh: berkoordinasi dengan staf dan pamong lain yang sekiranya bisa membantu dalam menyiapkan tempat, sarana prasarana, konsumsi, MC, dirijen lagu pada kegiatan musyawarah kalurahan)",
        "target_tahunan": 15,
        "satuan": "rapat",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 3.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 15.0,
        "jumlah_kolom": 15.0,
        "is_fraction": true,
        "master_kinerja_id": "4d92514d-5881-4bba-a7ff-38c27954e52d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya pencatatan dan inventarisasi aset kalurahan (contoh: menempel stiker nomor di kursi/meja/computer, dll dan dicatatkan di dalam buku aset)",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "b93e95e4-000d-4912-9b69-9b661d4b4b52",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya fasilitasi koordinasi pelayanan umum (contoh: menyampaikan kepada staf dan/atau pamong lain terkait update aturan pelayanan persuratan, update SOP pelayanan, dll)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "072d3654-4b84-455a-93f9-dc5959deefbf",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya kegiatan tata usaha, umum dan perencanaan terkait dengan keistimewaan (contoh: Pembuatan proposal usulan terkait Dana Keisimewaaan, pelaksanaan Musyawarah Kalurahan usulan kegiatan yang di danai Dana Keistimewaan)",
        "target_tahunan": 1,
        "satuan": null,
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "96accd3a-0b7f-4b25-8395-b0cbb7ff5788",
        "data_quality_status": "NEEDS_REVIEW"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Berkoordinasi dengan Pamong lainnya dan memastikan dokumen administrasi Pamong Kalurahan dilaksanakan sebagaimana peraturan yang berlaku (misal berkoordinasi dengan Ulu-ulu terkait Buku administrasi  Pembangunan, berkoordinasi dengan carik terkait buku agenda perkal berkoordinasi dengan Jagabay terkait administrasi pertanahan dll).",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "9f2bf953-94ae-4640-ad91-99f37bb71a14",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya penyediaan prasarana kantor kalurahan (contoh: Pemenuhan kebutuhan lampu, kipas angin, cat tembok, dll)",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "4d7c60d8-fd8e-47f8-9ef1-3b658e5ad2a5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya penyediaan prasarana pamong kalurahan (contoh: ATK, alat kebersihan dan alat listrikl)",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "b5b3d3a0-51af-4cc5-b9b3-b32ad6efa087",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya input data pamong di aplikasi dan manual (update) (contoh: Mencatat dan melakukan update berkala di buku pamong kalurahan/aparatur pamong kalurahan dan input/update berkala di aplikasi SID maupun SIAPDES maupun aplikasi lainnya yang relevan)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "8a2c325f-0624-4f56-987f-3787bbd6c618",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya pembuatan bagan susunan organisasi tata kerja pemerintah kalurahan (update) dan atau Lembaga lainnya",
        "target_tahunan": 1,
        "satuan": "bagan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "67171e31-b77b-452a-ac30-021ac1be5f24",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksanannya pemenuhan kebutuhan kerumahtanggaan pemerintah kalurahan (contoh: koordinasi terkait teknis dalam pemenuhan kebutuhan gula, gas, teh, sabun, dll)",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "2bab663a-30ac-44c6-998e-7fd8995b74c4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Terlaksananya pelaporan aset semester I dan semester II",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "f9b23bd2-126b-4434-a5c6-e9ba5dfec8fb",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Perencanaan, pelaksanaan, pengendalian dan evaluasi pelaksanaan urusan ketatausahaan, umum dan perencanaan",
        "output_indikator": "Tersusunnya Rencana Anggaran Biaya (RAB) dalam perencanaan kegiatan tahun berikutnya maupun Perubahan APBKAL di tahun berjalan.",
        "target_tahunan": 2,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "9a1580a3-20d1-4d81-8fb9-0d42e8f3e53d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyaluran siltap dan Jaminan Sosial bagi Lurah dan Pamong*",
        "target_tahunan": 5,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "b56facad-53f7-4b00-88b2-e14b3b17511b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyediaan Operasional Pemerintah Kalurahan*",
        "target_tahunan": 5,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "2bc92006-a384-4c5a-bdb0-80ee2fc71d11",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyediaan Operasional Pemerintah Kalurahan yang bersumber dari Dana Desa*",
        "target_tahunan": 5,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "f641ab31-5293-463a-b098-887eb9fed511",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Pembangunan/Rehabilitasi/Peningkatan Gedung/Prasarana Kantor Kalurahan*",
        "target_tahunan": 3,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": true,
        "master_kinerja_id": "1db85d71-b4d5-4360-aaa1-ac2259a0cfdf",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyelenggaraan Musyawarah Perencanaan Kalurahan/Pembahasan APBKal Kalurahan*",
        "target_tahunan": 2,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "83bca001-bafe-4538-b941-4993abd25200",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyelenggaraan Musyawarah Kalurahan Lainnya (Musduk, rembug warga dan lain-lain yang bersifat non-reguler)*",
        "target_tahunan": 1,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "0b094a72-500b-44a5-96ac-0afa1d2d7926",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Penyusunan Dokumen Perencaan Kalurahan (RPJM Kal./RKP Kal., dll)*",
        "target_tahunan": 1,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "c8e6be5c-c545-4a04-9b3b-8b0148e190c8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Pengelolaan/Administrasi/Inventarisasi/Penilaian Aset Kalurahan*",
        "target_tahunan": 1,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "23d33656-5b5b-4e06-a34e-399a4de3b15f",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "Melaksanakan perekapan presensi pamong setiap bulan dan melaporkannya",
        "target_tahunan": 4,
        "satuan": "bulan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 4.0,
        "jumlah_kolom": 4.0,
        "is_fraction": true,
        "master_kinerja_id": "cc6f005e-a909-492a-9eb2-f37501b8b5a1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan kegiatan anggaran",
        "output_indikator": "perjanjian kerja sama dengan penyedia atas pengadaan barang/jasa ( perjanjiann konsultan pembanguan, berkoordinasi dengan ulu-ulu terkait pengadaan meterial pembangunan kantor)",
        "target_tahunan": 2,
        "satuan": "Dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "cd26008e-0e12-4755-aac6-18378a3fcaf6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib. (contoh: Pencarian Peraturan Bupati Kulon Progo Nomor 67 Tahun 2019 tentang Pedoman Tata Naskah Dinas Pemerintah Kalurahan kemudian diterapkan dalam pembuatan surat dinas sekaligus mengarsipkannya dengan tertib)",
        "target_tahunan": 2,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 2.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "4144bbd0-ac1b-4b40-a527-f885c488cf84",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan kepada Lurah sesuai dengan bidang tugasnya. (laporan pelaksanaan pembangunan kantor)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "38bf6389-e11a-4482-b011-2dafb682f438",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "output_indikator": "Terlaksanannya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "target_tahunan": 2,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "e0a281e6-f8b8-4b78-a8e7-b93d1fc94847",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah.",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "78cb1756-ff7e-48ac-af4d-d859dd86b185",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam Tim Penyusunan RKP Kalurahan)",
        "target_tahunan": 3,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 3.0,
        "jumlah_kolom": 3.0,
        "is_fraction": true,
        "master_kinerja_id": "cc3f79e5-4186-4427-9ba7-cf429bd64892",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 10,
        "satuan": "arsip/dok.",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 2.0,
            "11": 2.0,
            "12": 4.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "eb2f167c-7c39-4380-b35f-6923505dc091",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran surat/dokumen berdasarkan tugas yang diberikan oleh Lurah.",
        "target_tahunan": 2,
        "satuan": "surat/dok.",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": true,
        "master_kinerja_id": "fd182fce-1bd8-458c-bb38-75253bcd3eb8",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan laporan pelaksanaan kegiatan sesuai bidang tugasnya setiap semester dan untuk pertanggungjawaban pelaksanaan APBKAL selama 1 tahun anggaran . (contoh: laporan penggunaan anggaran kegiatan dan sisa anggaran kegiatan, beserta alasannya apabila ada sisa anggaran)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "e5fa38f3-1aca-45d4-95ba-254bfaa6bdc6",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya penyusunan dan mengajukan SPP dan SPJ kegiatan kepada bendahara maksimal 5 hari kerja setelah kegiatan selesai dilaksanakan.",
        "target_tahunan": 10,
        "satuan": "SPP",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "e4e943dd-5839-4417-af26-8032e4c1d28c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melaporkan kepada lurah pelaksanaan program kegiatannya, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "88e184d1-8d77-4a68-ae8f-3245e07a3516",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Padukuhan (Musduk)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "5b65e9ff-2592-46de-b7ed-ad623311bb7c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "d999d011-9093-4ded-b6b8-511dddd17ad1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "7b5b14d2-3ec1-4774-a5f7-cf40cd20ccc2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini.",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "87647148-40e5-489a-a70b-6739bebe396b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "73951e13-e0df-42bd-8c7d-0c4fafaca4b1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "PALAPA",
        "rencana_kegiatan": "Melaksanaan tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Penulisan Informasi/berita tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya.",
        "target_tahunan": 5,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 0.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "baf05c5a-fedf-4e51-92af-5c17bd027367",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelaksanaan tugas Lurah di wilayah Padukuhan",
        "output_indikator": "Pembinaan Ketentraman dan Ketertiban, mobilitas penduduk, penataan administratif (misal Koordinasi, ikut serta, atau monitoring kegiatan siskamling. Mencatat dan membukukan mobilisasi penduduk)",
        "target_tahunan": 20,
        "satuan": "Kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "2ed26b10-83b3-46e5-b9b0-1eff66925528",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelaksanaan tugas Lurah di wilayah Padukuhan",
        "output_indikator": "Perencanaan, pelaksanaan dan evaluasi pembangunan di wilayahnya ( Misal Koordinasi dengan RT, RW, KKLKMK atau lainnya..)",
        "target_tahunan": 1,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "6cd5a601-6edf-4e49-8922-f8a0d0b2b922",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelaksanaan tugas Lurah di wilayah Padukuhan",
        "output_indikator": "Terlaksananya dan/atau menghadiri kegiatan kerja bakti, dan/atau kegiatan lain terkait dengan upaya menjaga kebersihan dan kesehatan lingkungan di tingkat padukuhan maupun RT.",
        "target_tahunan": 5,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 1.0,
            "11": 2.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "01361734-f82d-40dc-8089-b09b831002ac",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelaksanaan tugas Lurah di wilayah Padukuhan",
        "output_indikator": "Terlaksananya dan/atau menghadiri kegiatan persiapan pelaksanaan hajatan di masyarakat. (contoh: pernikahan, lamaran, pengajian, lelayu/pemberangkatan jenazah dan kegiatan masyarakat lainnya)",
        "target_tahunan": 10,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "19f673a5-8b10-4bd1-bf28-2d2d1331466d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelaksanaan tugas Lurah di wilayah Padukuhan",
        "output_indikator": "Terlaksananya pemantauan dan melaporkan kepada lurah terkait dengan penggunaan dan pemanfaatan tanah kalurahan di wilayah masing-masing (contoh: Pemantauan terhadap tanah Kalurahan yang diapaki Fasum/Fasus dan membukukan dalam dalam buku khusus sehingga dapt dibukukan jika terdapat perubahan penggunan",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "abc7ab8f-0ab4-433f-a377-d68e3029c22c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Mencari, mengumpulkan, menghimpun dan mengolah serta menyajikan data dan informasi yang berhubungan dengan bidang tugasnya",
        "output_indikator": "Tersusunnya dan terarsipkannya himpunan informasi mengenai regulasi, dan informasi terbaru sesuai bidang tugasnya, dan melaksanakan serta mengarsipkannya dengan tertib.(misal Mengarsip Perkal, Perbup dan atau mambuat database kependudukan diwilayahnya)",
        "target_tahunan": 1,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "32ff652d-6f80-47fd-987b-aeab87a3915a",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membantu pelayanan umum di kantor kalurahan;",
        "output_indikator": "Terlaksanannya terkait dengan pelayanan di kalurahan (contoh: surat keterangan usaha, surat keterangan domisili, surat keterangan tidak mampu, pengantar pernikahan, dan pelayanan lainnya yang dilayani oleh pemerintah kalurahan)",
        "target_tahunan": 20,
        "satuan": "surat",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "27a98d1a-f9eb-4f11-a62d-2cafaa24b899",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Membuat laporan pelaksanaan seluruh kegiatan sesuai bidang tugasnya",
        "output_indikator": "Tersusunnya laporan pelaksanaan kegiatan kepada Lurah sesuai dengan bidang tugasnya. (contoh: Menyampaikan laporan baik secara tertulis  kepada Lurah setelah melaksanakan penyelesaian permasalahan social yang terjadi di masyarakat, atau kegiatan lainnya baik yaang dianggarak APBKal maupun tidak dianggarkan)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "b70efd5f-b163-4cb6-b2f9-8afdee288e9b",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Memberikan saran dan pertimbangan kepada Lurah mengenai kebijakan dan tindakan yang akan diambil",
        "output_indikator": "Terlaksanannya penyampaian saran dan pertimbangan kepada Lurah mengenai kebijakan yang akan diambil",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "087e36a2-c232-4f81-863c-54f005c0977e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas disposisi surat, undangan dan/atau tugas lain dari Lurah dan melaporkan hasil pelaksanaannya kepada Lurah. (termasuk Undangan Kalurahan atau kapanewon)",
        "target_tahunan": 10,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "d5b0326c-d556-41f3-9f36-7de90ae162c1",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya tugas menjadi bagian dalam Tim Pelaksana Kegiatan (TPK), dan/atau Tim lainnya berdasarkan Surat Keputusan. (contoh: Masuk dalam TPK Kegiatan Posyandu, dll)",
        "target_tahunan": 1,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": true,
        "master_kinerja_id": "1901aeae-2dbf-4bc7-8f87-21cc2bb836d0",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tersusunnya arsip setiap dokumen dan/atau berkas atas bidang tugasnya (contoh: Mengarsipkan dokumen SPP-SPJ, berita acara, perjanjian, dll pada semua kegiatan bidang tugasnya dengan tertib sehingga apabila dibutuhkan setiap waktu siap untuk disajikan)",
        "target_tahunan": 5,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 2.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": true,
        "master_kinerja_id": "650fa85a-367d-42e4-9966-dd8d059d54b7",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengantaran dan/atau pengambilan surat/dokumen terkait dengan tugas kedinasan.",
        "target_tahunan": 20,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 4.0,
            "10": 4.0,
            "11": 6.0,
            "12": 6.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "8ce5b6b3-de95-461c-9c79-1bf061d295aa",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya monitoring dan evaluasi program kegiatan sesuai bidang tugasnya dan melaporkannya kepada lurah setiap bulan. (contoh: Melakukan evaluasi terhadap kegiatan yang dilakukakan di wilayahnua dan Melaporkan kepada lurah, termasuk permasalahan, hambatan, serta solusinya)",
        "target_tahunan": 1,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "4ecc7aa1-a19c-48e6-84af-3a8368cea596",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengadakan Musyawarah Padukuhan (Musduk) dan atau pertemuan lainnya",
        "target_tahunan": 2,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 1.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 2.0,
        "jumlah_kolom": 2.0,
        "is_fraction": false,
        "master_kinerja_id": "8f4681a2-c117-46cc-8476-bb4c28ec126d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Kalurahan (Muskal)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "47134d0b-93c8-4430-8cd6-087dce6618f5",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Mengikuti Musyawarah Rencana Pembangunan (Musrenbang)",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 1.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "802c85a1-76f4-4819-b9e2-5d5842a6c400",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya sambutan atau sebutan lainnya di acara hajatan di masyarakat (contoh: pernikahan, lamaran, pengajian, lelayu/pemberangkatan jenazah dan kegiatan masyarakat lainnya)",
        "target_tahunan": 10,
        "satuan": "acara",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 3.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": true,
        "master_kinerja_id": "b414b1fb-cdd9-4895-b186-5e9d44d28c86",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksanannya pengkondisian permasalahan dan/atau bencana yang terjadi di wilayahnya selanjutnya melaporkan kepada lurah (contoh: banjir, tanah longsor, masalah sosial kemasyarakatan, dll)",
        "target_tahunan": 5,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 1.0,
            "11": 1.0,
            "12": 1.0
        },
        "monthly_sum_calculated": 5.0,
        "jumlah_kolom": 5.0,
        "is_fraction": false,
        "master_kinerja_id": "e02e0af9-866d-4c30-8f7d-a21498a5551e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pendampingan pengantaran ODGJ, Donor darah atau Pengobatan",
        "target_tahunan": 1,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 1.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 1.0,
        "jumlah_kolom": 1.0,
        "is_fraction": false,
        "master_kinerja_id": "8cb56b7d-4eb1-4bc8-8613-0bd7e881993d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Terlaksananya pelaksanaan tugas lain yang diberikan oleh Lurah selain yang sudah tercantum dalam output kegiatan ini dan melaporakan hasil pelaksanaannya kepada lurah.",
        "target_tahunan": 10,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 3.0,
            "10": 2.0,
            "11": 2.0,
            "12": 3.0
        },
        "monthly_sum_calculated": 10.0,
        "jumlah_kolom": 10.0,
        "is_fraction": false,
        "master_kinerja_id": "4cd82808-4511-42e6-a5ea-7c9b7ea145df",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "mengikuti rapat koordinasi dan atau apel rutin",
        "target_tahunan": 20,
        "satuan": "Kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 5.0,
            "10": 5.0,
            "11": 5.0,
            "12": 5.0
        },
        "monthly_sum_calculated": 20.0,
        "jumlah_kolom": 20.0,
        "is_fraction": false,
        "master_kinerja_id": "b7982b14-d307-4165-8f54-65281e8c7913",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "DUKUH",
        "rencana_kegiatan": "Melaksanakan Tugas lain yang diberikan oleh Lurah",
        "output_indikator": "Tercapainya Pembayaran PBB-P2 (non-Tanah Desa) di Padukuhan dalam \n(5 SPPT=1 poin).",
        "target_tahunan": 10,
        "satuan": "poin",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 2.0,
            "10": 3.0,
            "11": 2.0,
            "12": 2.0
        },
        "monthly_sum_calculated": 9.0,
        "jumlah_kolom": 9.0,
        "is_fraction": true,
        "master_kinerja_id": "62972aa4-7fac-4e29-ae83-d7e22a09f57c",
        "data_quality_status": "NEEDS_REVIEW"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Kedisiplinan Pelaksanaan Tugas",
        "output_indikator": "Terlaksananya kehadiran masuk kerja dari 07.30 sampai dengan Pukul 15.45 pada hari Senin-Kamis, dan 15.30 pada hari Jumat (catatan: saat bulan Ramadhan menyesuaikan dengan ketentuan yang berlaku)",
        "target_tahunan": null,
        "satuan": "surat",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "63883915-656d-494d-b313-7f87fdf51e0d",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Kedisiplinan Pelaksanaan Tugas",
        "output_indikator": "Terlaksananya kehadiran kegiatan di kalurahan terkait dengan ketugasan (contoh: ikut dalam kegiatan rakor)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "e78c92b3-d5b3-4273-9ce9-78bfb73c97c2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Kedisiplinan Pelaksanaan Tugas",
        "output_indikator": "Terlaksananya kehadiran kegiatan di tingkat padukuhan terkait dengan ketugasan (contoh: menghadiri kegiatan musdus, atau kegiatan lain berdasarkan undangan yang diberikan di tingkat padukuhan)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "18c978f3-0619-4f7a-88e3-73edf4fc08a3",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Kedisiplinan Pelaksanaan Tugas",
        "output_indikator": "Terlaksananya kehadiran kegiatan luar kantor dalam penugasan lain (contoh: menghadiri kegiatan berdasarkan disposisi atau tugas yang diberikan oleh Lurah)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "8e91f12b-6f92-4a83-89b5-2b011fe30b61",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Membuat Surat Keterangan Usaha",
        "target_tahunan": null,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "d859a768-ba0d-4e34-b459-283100bed385",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Keterangan Tidak Mampu",
        "target_tahunan": null,
        "satuan": "produk",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": true,
        "master_kinerja_id": "834f7bc1-43d8-4d2b-904d-40d4579d1b19",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Izin Keramaian",
        "target_tahunan": null,
        "satuan": "surat",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "e98dbfa1-dc5b-4e27-a015-8db03fd38dfc",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Pengantar Nikah",
        "target_tahunan": null,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "d53af4cd-a589-440b-b453-e3e897c7f165",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Keterangan/Pengantar Kelahiran",
        "target_tahunan": null,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "7fba2897-ac05-460a-9c6a-5de3c4d2abc4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan terkait dengan pelayanan IMB/SPPT/sejenisnya",
        "target_tahunan": null,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "4c2cf2b2-8684-4437-9aae-87229ce0b5d2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Keterangan Domisili",
        "target_tahunan": null,
        "satuan": "tim",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": true,
        "master_kinerja_id": "c9dbb4fb-f649-4779-b3a6-6d9ec84610a2",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Keterangan Beda Nama",
        "target_tahunan": null,
        "satuan": "arsip",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": true,
        "master_kinerja_id": "2062f8c2-fcb5-45c7-84e8-c863df690ced",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Izin Usaha",
        "target_tahunan": null,
        "satuan": "dokumen",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "0a453a5b-104d-46e8-bac3-749ad5ad916e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Pengantar Pindah dan/atau Datang",
        "target_tahunan": null,
        "satuan": "laporan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "a8f0e25f-c2a5-404b-88a3-61580dbc2a73",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan Surat Pengantar Kematian/Pelayanan Terkait dengan Kematian",
        "target_tahunan": null,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "967a569d-ff73-497e-aa34-d5dc2148a531",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan terkait dengan pelayanan persyaratan pension atau sebutan lainnya",
        "target_tahunan": null,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "84defa87-b5b2-48a8-a123-209cf54f108e",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan terkait dengan pelayanan legalisasi",
        "target_tahunan": null,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "1f182902-5dda-4e22-bd55-1a86efd0d58c",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelayanan Prima (Keterangan: Pelayanan Selesai dalam waktu maksimal 10 menit)",
        "output_indikator": "Terlaksananya pembuatan/pelayanan pelayanan lain selain output kegiatan yang sudah tercantum pada kolom di atas.",
        "target_tahunan": null,
        "satuan": "acara",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": true,
        "master_kinerja_id": "19e4c8ad-e478-4e3f-89ca-c21d160b8ed7",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelaksanaan Tugas Pembantuan kepada Lurah dan Pamong",
        "output_indikator": "Terlaksananya kegiatan membantu menyiapkan, melaksanakan, serta pembersihan pelaksanaan rapat/pertemuan/kegiatan lain yang serupa baik kegiatan siang hari maupun malam hari (contoh: penyiapan sarana prasarana sebelum, saat, dan setelah pelaksanaan rapat/pertemuan/kegiatan lain yang serupa)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "fff7cd9e-3e4c-4179-8f18-df71ba9f7345",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelaksanaan Tugas Pembantuan kepada Lurah dan Pamong",
        "output_indikator": "Terlaksananya kegiatan membantu lurah, kasi kaur dan/atau dukuh dalam rangka melaksanakan tugas (contoh: mengambil ATK dari toko, membantu penggandaan, membantu penjilidan, dll)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "97a47c10-63d3-4fe1-b292-22c53ca3a6d4",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelaksanaan Tugas Pembantuan kepada Lurah dan Pamong",
        "output_indikator": "Terlaksananya kegiatan membantu lurah, kasi kaur dan/atau dukuh dalam rangka melaksanakan tugas (contoh: mengantar surat di tingkat padukuhan, kalurahan lain, dinas, maupun instansi lainnya)",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "8ca5e8c1-cecf-44ba-bd19-0246e2e46f63",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelaksanaan Tugas Pembantuan kepada Lurah dan Pamong",
        "output_indikator": "Terlaksananya kegiatan membantu Lurah, Kasi Kaur, dan Dukuh dalam pelaksanaan tugas selain yang sudah tercantum dalam output kegiatan.",
        "target_tahunan": null,
        "satuan": "kegiatan",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "c0e9dbae-e67c-4442-bbc0-aea52c58eff0",
        "data_quality_status": "OK"
    },
    {
        "jabatan": "STAF",
        "rencana_kegiatan": "Pelaksanaan Tugas Pembantuan kepada Lurah dan Pamong",
        "output_indikator": "Penulisan Informasi/berita tentang kegiatan, potensi atau prestasi sesuai bidang tugasnya.",
        "target_tahunan": null,
        "satuan": "kali",
        "target_bulanan": {
            "1": 0.0,
            "2": 0.0,
            "3": 0.0,
            "4": 0.0,
            "5": 0.0,
            "6": 0.0,
            "7": 0.0,
            "8": 0.0,
            "9": 0.0,
            "10": 0.0,
            "11": 0.0,
            "12": 0.0
        },
        "monthly_sum_calculated": 0.0,
        "jumlah_kolom": 0.0,
        "is_fraction": false,
        "master_kinerja_id": "ffdc8654-2d4d-45b5-ad93-8984566f4394",
        "data_quality_status": "OK"
    }
];

function switchJurnalVersion(version) {
    if (version === 'v1') {
        document.getElementById('jurnal-v1-container').style.display = 'grid';
        document.getElementById('jurnal-v2-container').style.display = 'none';
        document.getElementById('btn-jurnal-v1').className = 'btn btn-primary';
        document.getElementById('btn-jurnal-v2').className = 'btn btn-secondary';
    } else {
        document.getElementById('jurnal-v1-container').style.display = 'none';
        document.getElementById('jurnal-v2-container').style.display = 'block';
        document.getElementById('btn-jurnal-v1').className = 'btn btn-secondary';
        document.getElementById('btn-jurnal-v2').className = 'btn btn-primary';
        initJurnalV2();
    }
}

function initJurnalV2() {
    if (!currentEmployeeId) return;
    document.getElementById('jv2-date').value = new Date().toLocaleDateString('en-CA');
    
    // Get user's role
    const emp = employees.find(e => e.id === currentEmployeeId);
    if (!emp) return;
    
    let userRole = (parseEmployeeExtra(emp).role || "").toUpperCase();
    
    // If it's Dukuh Kalidengen I/II/Sidatan, standardize to "DUKUH"
    if (userRole.includes("DUKUH")) {
        userRole = "DUKUH";
    }

    // Filter master matrix
    const availableMasters = MASTER_MATRIKS_DUMMY.filter(m => m.jabatan === userRole);
    
    // Extract unique rencana kegiatan
    const uniqueRencana = [...new Set(availableMasters.map(m => m.rencana_kegiatan))];
    
    const rencanaSelect = document.getElementById('jv2-rencana');
    rencanaSelect.innerHTML = '<option value="">-- Pilih Rencana Kegiatan --</option>' + 
        uniqueRencana.map(r => `<option value="${r}">${r}</option>`).join('');
        
    // Reset output
    document.getElementById('jv2-output').innerHTML = '<option value="">-- Pilih Output --</option>';
    document.getElementById('jv2-target-label').innerText = "Pilih output untuk melihat target";
    
    renderPersonalJournalsV2();
}

function handleRencanaKegiatanChange() {
    const emp = employees.find(e => e.id === currentEmployeeId);
    let userRole = (parseEmployeeExtra(emp).role || "").toUpperCase();
    if (userRole.includes("DUKUH")) userRole = "DUKUH";
    
    const rencana = document.getElementById('jv2-rencana').value;
    const availableMasters = MASTER_MATRIKS_DUMMY.filter(m => m.jabatan === userRole && m.rencana_kegiatan === rencana);
    
    const outputSelect = document.getElementById('jv2-output');
    outputSelect.innerHTML = '<option value="">-- Pilih Output --</option>' + 
        availableMasters.map(m => {
            const badge = m.data_quality_status === "NEEDS_REVIEW" ? " ⚠️ Perlu Review" : "";
            return `<option value="${m.master_kinerja_id}">${m.output_indikator}${badge}</option>`;
        }).join('');
        
    document.getElementById('jv2-target-label').innerText = "Pilih output untuk melihat target";
}

function handleOutputIndikatorChange() {
    const matrikId = document.getElementById('jv2-output').value;
    const matrik = MASTER_MATRIKS_DUMMY.find(m => m.master_kinerja_id === matrikId);
    
    if (matrik) {
        let t_bulan = 0;
        try {
            const d = new Date(document.getElementById('jv2-date').value);
            const m_idx = d.getMonth() + 1; // 1-12
            t_bulan = matrik.target_bulanan[m_idx] || 0;
        } catch(e) {
            t_bulan = 0;
        }
        
        let satuan_str = matrik.satuan ? matrik.satuan : "Belum ditentukan";
        let target_str = matrik.target_tahunan === null ? "-" : t_bulan;
        
        document.getElementById('jv2-target-label').innerText = `Target Bulanan: ${target_str} ${satuan_str}`;
        if (matrik.data_quality_status === "NEEDS_REVIEW") {
            document.getElementById('jv2-target-label').innerHTML += ` <span style="color:#f59e0b;font-size:0.75rem;">(⚠️ Perlu Review)</span>`;
        }
        
        document.getElementById('jv2-satuan-label').innerText = satuan_str;
        
        document.getElementById('jv2-master-id').value = matrik.master_kinerja_id;
        document.getElementById('jv2-satuan').value = satuan_str;
        document.getElementById('jv2-target-bulanan').value = target_str;
        
        const realisasiInput = document.getElementById('jv2-realisasi');
        if (matrik.is_fraction) {
            realisasiInput.step = "0.1";
        } else {
            realisasiInput.step = "1";
        }
    } else {
        document.getElementById('jv2-target-label').innerText = "Pilih output untuk melihat target";
        document.getElementById('jv2-satuan-label').innerText = "Satuan";
    }
}

function calcDurationV2() {
    const start = document.getElementById('jv2-start-time').value;
    const end = document.getElementById('jv2-end-time').value;
    
    if (start && end) {
        const dStart = new Date("2000-01-01T" + start);
        const dEnd = new Date("2000-01-01T" + end);
        let diffHours = (dEnd - dStart) / (1000 * 60 * 60);
        if (diffHours < 0) diffHours += 24; // If crosses midnight
        document.getElementById('jv2-durasi').value = diffHours.toFixed(2);
    }
}

function submitJurnalV2() {
    const matrikId = document.getElementById('jv2-master-id').value;
    const date = document.getElementById('jv2-date').value;
    const start = document.getElementById('jv2-start-time').value;
    const end = document.getElementById('jv2-end-time').value;
    const realisasi = parseFloat(document.getElementById('jv2-realisasi').value);
    const kategori = document.getElementById('jv2-kategori').value;
    const lokasi = document.getElementById('jv2-lokasi').value;
    const uraian = document.getElementById('jv2-uraian').value;
    const bukti = document.getElementById('jv2-bukti').value;
    const durasi = parseFloat(document.getElementById('jv2-durasi').value);
    
    if (!matrikId || !date || !start || !end || isNaN(realisasi) || !uraian) {
        showToast("Mohon lengkapi semua field wajib (Waktu, Output, Realisasi, Uraian)!", "error");
        return;
    }

    const matrik = MASTER_MATRIKS_DUMMY.find(m => m.master_kinerja_id === matrikId);
    if (!matrik.is_fraction && !Number.isInteger(realisasi)) {
        showToast(`Realisasi untuk satuan "${matrik.satuan}" harus berupa angka bulat!`, "error");
        return;
    }

    const emp = employees.find(e => e.id === currentEmployeeId);
    let userRole = parseEmployeeExtra(emp).role || "";
    let padukuhan = "-";
    if (userRole.toUpperCase().includes("DUKUH")) {
        padukuhan = userRole.split("Dukuh")[1]?.trim() || "-";
        userRole = "DUKUH";
    }
    
    let t_bulan = 0;
    try {
        const d = new Date(date);
        const m_idx = d.getMonth() + 1;
        t_bulan = matrik.target_bulanan[m_idx] || 0;
    } catch(e) { t_bulan = 0; }
    
    const newJurnal = {
        id: "jv2-" + Date.now(),
        employee_id: currentEmployeeId,
        jabatan: userRole,
        padukuhan: padukuhan,
        master_kinerja_id: matrikId,
        rencana_kegiatan: matrik.rencana_kegiatan,
        output_indikator: matrik.output_indikator,
        target_bulanan: matrik.target_tahunan === null ? "-" : t_bulan,
        satuan: matrik.satuan,
        realisasi: realisasi,
        kategori: kategori,
        tanggal: date,
        jam_mulai: start,
        jam_selesai: end,
        durasi: durasi,
        lokasi: lokasi,
        uraian: uraian,
        bukti_dokumen: bukti,
        status: "Diajukan",
        catatan_verifikator: ""
    };
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    v2Journals.push(newJurnal);
    localStorage.setItem("apresi_journals_v2", JSON.stringify(v2Journals));
    
    showToast("Jurnal Matrik V2 berhasil disimpan (Demo LocalStorage)!", "success");
    
    // Clear forms
    document.getElementById('jv2-realisasi').value = "";
    document.getElementById('jv2-uraian').value = "";
    document.getElementById('jv2-bukti').value = "";
    
    renderPersonalJournalsV2();
}

function renderPersonalJournalsV2() {
    const tbody = document.getElementById('personal-journal-v2-body');
    if (!tbody) return;
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    const myJournals = v2Journals.filter(j => j.employee_id === currentEmployeeId).sort((a,b) => b.id.localeCompare(a.id));
    
    if (myJournals.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">Belum ada jurnal V2</td></tr>`;
        return;
    }
    
    tbody.innerHTML = myJournals.map(j => {
        let statusBadge = `<span class="badge" style="background:#3b82f6;color:#fff;">${j.status}</span>`;
        if (j.status === "Disetujui") statusBadge = `<span class="badge badge-hadir">Disetujui</span>`;
        if (j.status === "Revisi" || j.status === "Ditolak") statusBadge = `<span class="badge badge-absen">${j.status}</span>`;
        
        let noteStr = j.catatan_verifikator ? `<div style="font-size:0.75rem; color:#f59e0b; margin-top:4px;">Catatan: ${j.catatan_verifikator}</div>` : '';
        let editBtn = '';
        if (j.status === "Revisi" || j.status === "Ditolak") {
            editBtn = `<div style="margin-top: 0.5rem;"><button class="btn btn-secondary" style="padding: 0.2rem 0.5rem; font-size: 0.7rem; border: 1px solid #3b82f6;" onclick="editJurnalV2('${j.id}')">✏️ Perbaiki</button></div>`;
        }

        let satuan_str = j.satuan ? j.satuan : "Belum ditentukan";
        return `
            <tr>
                <td style="font-size:0.8rem;">${formatDateIndo(j.tanggal)}<br><span style="color:var(--text-secondary);">${j.jam_mulai} - ${j.jam_selesai} (${j.durasi}j)</span></td>
                <td><strong style="font-size:0.85rem;">${j.rencana_kegiatan}</strong><br><span style="font-size:0.8rem;color:var(--text-secondary);">${j.output_indikator}</span></td>
                <td><div style="font-weight:bold;">${j.realisasi} ${satuan_str}</div><div style="font-size:0.75rem;color:var(--text-secondary);">Target: ${j.target_bulanan}</div></td>
                <td style="font-size:0.8rem;">${j.uraian}${j.bukti_dokumen ? `<br><a href="${j.bukti_dokumen}" target="_blank" style="color:var(--primary);text-decoration:none;">📎 Bukti</a>` : ''}</td>
                <td>${statusBadge}${noteStr}${editBtn}</td>
            </tr>
        `;
    }).join('');
}

window.editJurnalV2 = function(id) {
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    const jIndex = v2Journals.findIndex(x => x.id === id);
    if (jIndex === -1) return;
    
    const j = v2Journals[jIndex];
    document.getElementById('jv2-date').value = j.tanggal;
    document.getElementById('jv2-start-time').value = j.jam_mulai;
    document.getElementById('jv2-end-time').value = j.jam_selesai;
    document.getElementById('jv2-rencana').value = j.rencana_kegiatan;
    
    // Trigger cascade manually
    handleRencanaKegiatanChange();
    
    setTimeout(() => {
        document.getElementById('jv2-output').value = j.master_kinerja_id;
        handleOutputIndikatorChange();
        
        document.getElementById('jv2-realisasi').value = j.realisasi;
        document.getElementById('jv2-kategori').value = j.kategori;
        document.getElementById('jv2-lokasi').value = j.lokasi || "";
        document.getElementById('jv2-uraian').value = j.uraian;
        document.getElementById('jv2-bukti').value = j.bukti_dokumen || "";
        document.getElementById('jv2-durasi').value = j.durasi;
        
        // Remove old entry so saving creates a new Diajukan state
        v2Journals.splice(jIndex, 1);
        localStorage.setItem("apresi_journals_v2", JSON.stringify(v2Journals));
        renderPersonalJournalsV2();
        
        showToast("Mode perbaikan aktif! Data lama dihapus sementara, silakan kirim ulang setelah diperbaiki.", "info");
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 100);
}



// ==========================================
// TAHAP 2 - ADMIN JURNAL V2 (BETA - LOCAL DEMO)
// ==========================================

function switchAdminJurnalV2View(view) {
    if (view === 'list') {
        document.getElementById('admin-jv2-list-view').style.display = 'block';
        document.getElementById('admin-jv2-rekap-view').style.display = 'none';
        document.getElementById('btn-admin-jv2-list').className = 'btn btn-primary';
        document.getElementById('btn-admin-jv2-rekap').className = 'btn btn-secondary';
        renderAdminJurnalV2();
    } else {
        document.getElementById('admin-jv2-list-view').style.display = 'none';
        document.getElementById('admin-jv2-rekap-view').style.display = 'block';
        document.getElementById('btn-admin-jv2-list').className = 'btn btn-secondary';
        document.getElementById('btn-admin-jv2-rekap').className = 'btn btn-primary';
        renderAdminRekapV2();
    }
}

function updateAdminDashboardV2Counters() {
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    document.getElementById('jv2-admin-diajukan').innerText = v2Journals.filter(j => j.status === 'Diajukan').length;
    document.getElementById('jv2-admin-disetujui').innerText = v2Journals.filter(j => j.status === 'Disetujui').length;
    document.getElementById('jv2-admin-revisi').innerText = v2Journals.filter(j => j.status === 'Revisi').length;
    document.getElementById('jv2-admin-ditolak').innerText = v2Journals.filter(j => j.status === 'Ditolak').length;
}

function renderAdminJurnalV2() {
    updateAdminDashboardV2Counters();
    const tbody = document.getElementById('admin-jv2-body');
    if (!tbody) return;
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    
    const statusFilter = document.getElementById('jv2-filter-status').value;
    if (statusFilter !== 'ALL') {
        v2Journals = v2Journals.filter(j => j.status === statusFilter);
    }
    
    v2Journals.sort((a,b) => b.id.localeCompare(a.id));
    
    if (v2Journals.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-secondary);">Tidak ada data jurnal V2 ditemukan.</td></tr>`;
        return;
    }
    
    tbody.innerHTML = v2Journals.map(j => {
        let statusBadge = `<span class="badge" style="background:#3b82f6;color:#fff;">${j.status}</span>`;
        if (j.status === "Disetujui") statusBadge = `<span class="badge badge-hadir">Disetujui</span>`;
        if (j.status === "Revisi" || j.status === "Ditolak") statusBadge = `<span class="badge badge-absen">${j.status}</span>`;
        
        const emp = employees.find(e => e.id === j.employee_id) || { name: 'Unknown' };
        let empStr = `<strong>${emp.name}</strong><br><span style="font-size:0.8rem;color:var(--text-secondary);">${j.jabatan}${j.padukuhan !== '-' ? ' ' + j.padukuhan : ''}</span>`;
        
        let satuan_str = j.satuan ? j.satuan : "Belum ditentukan";
        
        return `
            <tr style="cursor:pointer;" onclick="if(event.target.tagName!=='BUTTON') viewDetailJurnalV2('${j.id}')" title="Klik untuk melihat detail">
                <td style="font-size:0.8rem;">${formatDateIndo(j.tanggal)}</td>
                <td>${empStr}</td>
                <td><strong style="font-size:0.85rem;">${j.rencana_kegiatan}</strong><br><span style="font-size:0.8rem;color:var(--text-secondary);">${j.output_indikator}</span></td>
                <td><div style="font-weight:bold;">${j.realisasi} ${satuan_str}</div><div style="font-size:0.75rem;color:var(--text-secondary);">Target: ${j.target_bulanan}</div></td>
                <td>${statusBadge}</td>
                <td>
                    <button class="btn btn-secondary" style="padding: 0.3rem 0.6rem; font-size: 0.75rem;" onclick="viewDetailJurnalV2('${j.id}')">Detail</button>
                </td>
            </tr>
        `;
    }).join('');
}

function viewDetailJurnalV2(id) {
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    const j = v2Journals.find(x => x.id === id);
    if (!j) return;
    
    const emp = employees.find(e => e.id === j.employee_id) || { name: 'Unknown' };
    const pct = j.target_bulanan === "-" || isNaN(j.target_bulanan) || j.target_bulanan == 0 ? "-" : Math.min((j.realisasi / j.target_bulanan) * 100, 100).toFixed(1);
    const satuan_str = j.satuan ? j.satuan : "Belum ditentukan";
    
    let html = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1rem;">
            <div style="background: rgba(0,0,0,0.2); padding: 1rem; border-radius: 8px;">
                <h4 style="color:var(--primary); margin-bottom: 0.5rem;">Identitas</h4>
                <table style="width: 100%; font-size: 0.85rem;">
                    <tr><td style="width: 40%; color: var(--text-secondary);">Nama</td><td>: ${emp.name}</td></tr>
                    <tr><td style="color: var(--text-secondary);">Jabatan</td><td>: ${j.jabatan}</td></tr>
                    <tr><td style="color: var(--text-secondary);">Padukuhan</td><td>: ${j.padukuhan}</td></tr>
                </table>
            </div>
            <div style="background: rgba(0,0,0,0.2); padding: 1rem; border-radius: 8px;">
                <h4 style="color:var(--primary); margin-bottom: 0.5rem;">Pelaksanaan</h4>
                <table style="width: 100%; font-size: 0.85rem;">
                    <tr><td style="width: 40%; color: var(--text-secondary);">Waktu</td><td>: ${formatDateIndo(j.tanggal)} (${j.jam_mulai} - ${j.jam_selesai})</td></tr>
                    <tr><td style="color: var(--text-secondary);">Durasi</td><td>: ${j.durasi} Jam</td></tr>
                    <tr><td style="color: var(--text-secondary);">Kategori</td><td>: ${j.kategori}</td></tr>
                    <tr><td style="color: var(--text-secondary);">Lokasi</td><td>: ${j.lokasi || '-'}</td></tr>
                </table>
            </div>
        </div>
        
        <div style="background: rgba(0,0,0,0.2); padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">
            <h4 style="color:var(--primary); margin-bottom: 0.5rem;">Kinerja</h4>
            <table style="width: 100%; font-size: 0.85rem;">
                <tr><td style="width: 30%; color: var(--text-secondary);">Rencana</td><td>: <strong>${j.rencana_kegiatan}</strong></td></tr>
                <tr><td style="color: var(--text-secondary);">Output</td><td>: ${j.output_indikator}</td></tr>
                <tr><td style="color: var(--text-secondary);">Target</td><td>: ${j.target_bulanan} ${satuan_str}</td></tr>
                <tr><td style="color: var(--text-secondary);">Realisasi</td><td>: <strong style="color:var(--primary);">${j.realisasi} ${satuan_str}</strong> (Capaian: ${pct !== "-" ? pct + "%" : "-"})</td></tr>
                <tr><td style="color: var(--text-secondary); vertical-align: top;">Uraian</td><td>: ${j.uraian}</td></tr>
                <tr><td style="color: var(--text-secondary);">Bukti</td><td>: ${j.bukti_dokumen ? `<a href="${j.bukti_dokumen}" target="_blank" style="color:var(--primary);">Buka Link</a>` : '-'}</td></tr>
            </table>
        </div>
        
        <div style="background: rgba(0,0,0,0.2); padding: 1rem; border-radius: 8px;">
            <h4 style="color:var(--primary); margin-bottom: 0.5rem;">Verifikasi</h4>
            <table style="width: 100%; font-size: 0.85rem;">
                <tr><td style="width: 30%; color: var(--text-secondary);">Status Saat Ini</td><td>: <strong>${j.status}</strong></td></tr>
                <tr><td style="color: var(--text-secondary);">Catatan</td><td>: ${j.catatan_verifikator || '-'}</td></tr>
                ${j.verified_at ? `<tr><td style="color: var(--text-secondary);">Waktu Verif</td><td>: ${new Date(j.verified_at).toLocaleString('id-ID')}</td></tr>` : ''}
                ${j.verified_by ? `<tr><td style="color: var(--text-secondary);">Oleh</td><td>: ${j.verified_by}</td></tr>` : ''}
            </table>
        </div>
    `;
    
    document.getElementById('jv2-detail-content').innerHTML = html;
    
    let actionsHtml = '';
    if (j.status !== "Disetujui") {
        actionsHtml += `<button class="btn btn-primary" onclick="verifyJurnalV2('${j.id}', 'Disetujui')">Setujui</button>`;
    }
    if (j.status !== "Revisi") {
        actionsHtml += `<button class="btn btn-secondary" style="border: 1px solid #f59e0b; color: #f59e0b;" onclick="verifyJurnalV2('${j.id}', 'Revisi')">Minta Revisi</button>`;
    }
    if (j.status !== "Ditolak") {
        actionsHtml += `<button class="btn btn-danger" onclick="verifyJurnalV2('${j.id}', 'Ditolak')">Tolak</button>`;
    }
    
    document.getElementById('jv2-modal-actions').innerHTML = actionsHtml;
    document.getElementById('modal-jv2-detail').style.display = 'flex';
}

function verifyJurnalV2(id, action) {
    let note = "";
    if (action === "Revisi") {
        note = prompt("Masukkan catatan revisi wajib untuk pamong:");
        if (note === null || note.trim() === "") {
            showToast("Catatan revisi tidak boleh kosong!", "error");
            return;
        }
    } else if (action === "Ditolak") {
        note = prompt("Masukkan alasan penolakan wajib:");
        if (note === null || note.trim() === "") {
            showToast("Alasan penolakan tidak boleh kosong!", "error");
            return;
        }
    } else {
        note = "Disetujui oleh atasan.";
    }
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    const idx = v2Journals.findIndex(x => x.id === id);
    if (idx > -1) {
        v2Journals[idx].previous_status = v2Journals[idx].status;
        v2Journals[idx].status = action;
        v2Journals[idx].catatan_verifikator = note;
        v2Journals[idx].verified_at = new Date().toISOString();
        const currentAdmin = employees.find(e => e.id === currentEmployeeId);
        v2Journals[idx].verified_by = currentAdmin ? currentAdmin.name : "Admin";
        
        localStorage.setItem("apresi_journals_v2", JSON.stringify(v2Journals));
        showToast(`Jurnal berhasil diubah menjadi ${action}.`, "success");
        
        document.getElementById('modal-jv2-detail').style.display = 'none';
        renderAdminJurnalV2();
    }
}

function renderAdminRekapV2() {
    const tbody = document.getElementById('admin-jv2-rekap-body');
    const container = document.getElementById('jv2-rekap-pegawai-container');
    if (!tbody || !container) return;
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    
    // Group per employee
    const empStats = {};
    const indicatorStats = {};
    
    v2Journals.forEach(j => {
        // Emp Stats init
        if (!empStats[j.employee_id]) {
            const emp = employees.find(e => e.id === j.employee_id) || { name: 'Unknown' };
            empStats[j.employee_id] = {
                name: emp.name,
                jabatan: j.jabatan,
                padukuhan: j.padukuhan,
                total: 0,
                disetujui: 0,
                revisi: 0,
                ditolak: 0,
                indicators: new Set()
            };
        }
        
        // Count statuses
        empStats[j.employee_id].total++;
        if (j.status === "Disetujui") empStats[j.employee_id].disetujui++;
        if (j.status === "Revisi") empStats[j.employee_id].revisi++;
        if (j.status === "Ditolak") empStats[j.employee_id].ditolak++;
        
        // Indicator Stats
        const indKey = `${j.employee_id}_${j.master_kinerja_id}`;
        if (!indicatorStats[indKey]) {
            indicatorStats[indKey] = {
                employee_id: j.employee_id,
                name: empStats[j.employee_id].name,
                jabatan: j.jabatan,
                padukuhan: j.padukuhan,
                rencana: j.rencana_kegiatan,
                output: j.output_indikator,
                target: j.target_bulanan,
                satuan: j.satuan,
                realisasi_disetujui: 0
            };
            empStats[j.employee_id].indicators.add(indKey);
        }
        
        if (j.status === "Disetujui") {
            indicatorStats[indKey].realisasi_disetujui += parseFloat(j.realisasi);
        }
    });
    
    // Render Indicator Table
    tbody.innerHTML = Object.values(indicatorStats).map(ind => {
        let capaian = 0;
        if (ind.target > 0) {
            capaian = Math.min((ind.realisasi_disetujui / ind.target) * 100, 100);
        }
        
        return `
            <tr>
                <td><strong>${ind.name}</strong><br><span style="font-size:0.8rem;color:var(--text-secondary);">${ind.jabatan}${ind.padukuhan !== '-' ? ' ' + ind.padukuhan : ''}</span></td>
                <td><strong style="font-size:0.85rem;">${ind.rencana}</strong><br><span style="font-size:0.8rem;color:var(--text-secondary);">${ind.output}</span></td>
                <td style="text-align: center;">${ind.target} ${ind.satuan}</td>
                <td style="text-align: center; color: var(--primary);"><strong>${ind.realisasi_disetujui} ${ind.satuan}</strong></td>
                <td style="text-align: center;"><strong>${capaian.toFixed(1)}%</strong></td>
            </tr>
        `;
    }).join('');
    
    if (Object.values(indicatorStats).length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">Belum ada data rekapitulasi.</td></tr>`;
    }
    
    // Render Employee Cards
    container.innerHTML = Object.values(empStats).map(e => {
        // Calculate average achievement
        let totalPct = 0;
        let countInd = 0;
        let achievedInd = 0;
        
        e.indicators.forEach(indKey => {
            const ind = indicatorStats[indKey];
            if (ind.target > 0) {
                const pct = Math.min((ind.realisasi_disetujui / ind.target) * 100, 100);
                totalPct += pct;
                countInd++;
                if (pct >= 100) achievedInd++;
            }
        });
        
        const avg = countInd > 0 ? (totalPct / countInd) : 0;
        
        return `
            <div style="background: rgba(0,0,0,0.2); padding: 1.5rem; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);">
                <h4 style="margin-bottom: 0.25rem;">${e.name}</h4>
                <div style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 1rem;">${e.jabatan}${e.padukuhan !== '-' ? ' ' + e.padukuhan : ''}</div>
                
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; font-size: 0.85rem; margin-bottom: 1rem;">
                    <div style="background: rgba(255,255,255,0.05); padding: 0.5rem; border-radius: 6px;">Total Jurnal: <strong>${e.total}</strong></div>
                    <div style="background: rgba(16,185,129,0.1); color: #10b981; padding: 0.5rem; border-radius: 6px;">Disetujui: <strong>${e.disetujui}</strong></div>
                    <div style="background: rgba(245,158,11,0.1); color: #f59e0b; padding: 0.5rem; border-radius: 6px;">Revisi: <strong>${e.revisi}</strong></div>
                    <div style="background: rgba(239,68,68,0.1); color: #ef4444; padding: 0.5rem; border-radius: 6px;">Ditolak: <strong>${e.ditolak}</strong></div>
                </div>
                
                <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 1rem; font-size: 0.85rem;">
                    <div style="display: flex; justify-content: space-between; margin-bottom: 0.5rem;">
                        <span style="color: var(--text-secondary);">Indikator Tercapai</span>
                        <strong>${achievedInd} / ${countInd}</strong>
                    </div>
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-secondary);">Rata-rata Capaian</span>
                        <strong style="color: var(--primary);">${avg.toFixed(1)}%</strong>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    
    if (Object.values(empStats).length === 0) {
        container.innerHTML = `<div style="text-align:center; color:var(--text-secondary); width: 100%;">Belum ada data rekapitulasi.</div>`;
    }
}

function exportRekapJurnalV2() {
    if (typeof XLSX === "undefined") {
        showToast("Library Excel tidak tersedia.", "error");
        return;
    }
    
    let v2Journals = JSON.parse(localStorage.getItem("apresi_journals_v2") || "[]");
    const indicatorStats = {};
    
    v2Journals.forEach(j => {
        const emp = employees.find(e => e.id === j.employee_id) || { name: 'Unknown' };
        const indKey = `${j.employee_id}_${j.master_kinerja_id}`;
        if (!indicatorStats[indKey]) {
            indicatorStats[indKey] = {
                nama: emp.name,
                jabatan: j.jabatan,
                padukuhan: j.padukuhan,
                rencana: j.rencana_kegiatan,
                output: j.output_indikator,
                target: j.target_bulanan,
                satuan: j.satuan,
                realisasi: 0
            };
        }
        if (j.status === "Disetujui") {
            indicatorStats[indKey].realisasi += parseFloat(j.realisasi);
        }
    });
    
    let rowNum = 1;
    const exportData = Object.values(indicatorStats).map(ind => {
        let capaian = 0;
        if (ind.target > 0) {
            capaian = Math.min((ind.realisasi / ind.target) * 100, 100);
        }
        
        return {
            "No": rowNum++,
            "Nama": ind.nama,
            "Jabatan": ind.jabatan,
            "Padukuhan": ind.padukuhan,
            "Rencana Kegiatan": ind.rencana,
            "Output/Indikator": ind.output,
            "Target": ind.target,
            "Realisasi (Disetujui)": ind.realisasi,
            "Satuan": ind.satuan,
            "Capaian (%)": capaian.toFixed(1) + "%",
            "Status": "DEMO V2"
        };
    });
    
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rekap Kinerja V2");
    XLSX.writeFile(wb, `Laporan_Kinerja_Bulanan_V2.xlsx`);
}
