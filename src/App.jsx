import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search, Users, Calendar, GitBranch, Plus, Edit3, Trash2, Lock,
  ZoomIn, ZoomOut, Maximize2, Download, Upload, History, RotateCcw,
  X, Camera, Heart, MapPin, Briefcase, GraduationCap, AlertTriangle,
  Check, Share2, Network, ChevronRight, ChevronDown, ChevronsUpDown
} from 'lucide-react';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot } from 'firebase/firestore';

// --- Firebase Setup ---
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const HAS_FIREBASE = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
let db = null;
let auth = null;

if (HAS_FIREBASE) {
  const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);
}

const VIEW_PASSCODE = import.meta.env.VITE_VIEW_PASSCODE || 'FamilyView2026';
const ADMIN_PASSCODE = import.meta.env.VITE_ADMIN_PASSCODE || 'SakhalkarAdmin';
const LOCAL_KEY = 'sakhalkar_family_tree_v2_1';

const SEED_DATA = {
  persons: [
    { id: 'p_tejas', firstName: 'Tejas', lastName: 'Sakhalkar', aliases: [], gender: 'M', dob: '2001-01-03', isLiving: true, city: 'Bengaluru', parentUnionId: null },
  ],
  unions: [],
  auditLog: [],
};

// --- Helpers ---
const fullName = (p) => (p ? `${p.firstName} ${p.lastName || ''}`.trim() : '');

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const getNextOccurrenceDays = (iso) => {
  if (!iso) return null;
  const parts = iso.split('-');
  if (parts.length < 3) return null;
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let next = new Date(today.getFullYear(), month, day);
  if (next < today) next = new Date(today.getFullYear() + 1, month, day);
  return Math.round((next - today) / (1000 * 60 * 60 * 24));
};

const compressImageToWebP = (file) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => {
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL('image/webp', 0.72));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

// --- Reusable Searchable Dropdown (handles 750+ items smoothly) ---
function SearchableSelect({ options, value, onChange, placeholder = 'Search...', emptyLabel = '— None —', allowEmpty = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? options.filter((o) => (o.searchText || o.label).toLowerCase().includes(q))
      : options;
    return list.slice(0, 60);
  }, [options, query]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setQuery(''); }}
        className="w-full px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-left text-sm flex items-center justify-between gap-2 hover:border-teal-500 focus:ring-2 focus:ring-teal-500 focus:outline-none"
      >
        <span className={`truncate ${selected ? 'text-stone-900 font-medium' : 'text-stone-400'}`}>
          {selected ? selected.label : emptyLabel}
        </span>
        <ChevronsUpDown className="w-4 h-4 text-stone-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 bg-white rounded-xl shadow-xl border border-stone-200 z-50 overflow-hidden">
          <div className="p-2 border-b border-stone-100 flex items-center gap-2 bg-stone-50">
            <Search className="w-4 h-4 text-stone-400 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full text-sm bg-transparent focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="text-stone-400 hover:text-stone-600">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-60 overflow-y-auto">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => { onChange(''); setOpen(false); }}
                className="w-full text-left px-3 py-2 text-sm text-stone-500 hover:bg-stone-50 border-b border-stone-100"
              >
                {emptyLabel}
              </button>
            )}
            {filtered.length === 0 && (
              <div className="px-3 py-4 text-xs text-stone-400 text-center">No matches found</div>
            )}
            {filtered.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => { onChange(opt.value); setOpen(false); }}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-teal-50 flex items-center justify-between gap-2 border-b last:border-0 border-stone-50 ${
                  opt.value === value ? 'bg-teal-50/70 font-semibold text-teal-900' : 'text-stone-800'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {opt.sublabel && <span className="text-xs text-stone-400 shrink-0 truncate max-w-[40%]">{opt.sublabel}</span>}
              </button>
            ))}
            {filtered.length === 60 && (
              <div className="px-3 py-1.5 text-[11px] text-stone-400 bg-stone-50 text-center">
                Showing top 60 matches — type more to narrow down
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// --- Relationship Path Finder (BFS) ---
function findRelationshipPath(persons, unions, startId, endId) {
  if (!startId || !endId || startId === endId) return null;
  const pMap = Object.fromEntries(persons.map((p) => [p.id, p]));
  const uMap = Object.fromEntries(unions.map((u) => [u.id, u]));

  const adj = {};
  const addEdge = (a, b, rel) => {
    if (!adj[a]) adj[a] = [];
    adj[a].push({ to: b, rel });
  };

  unions.forEach((u) => {
    const [a, b] = u.partnerIds || [];
    if (a && b) {
      addEdge(a, b, 'spouse');
      addEdge(b, a, 'spouse');
    }
  });

  persons.forEach((p) => {
    if (p.parentUnionId && uMap[p.parentUnionId]) {
      (uMap[p.parentUnionId].partnerIds || []).forEach((pid) => {
        addEdge(p.id, pid, 'parent');
        addEdge(pid, p.id, 'child');
      });
    }
  });

  const queue = [[{ id: startId, rel: null }]];
  const visited = new Set([startId]);

  while (queue.length) {
    const path = queue.shift();
    const curr = path[path.length - 1].id;
    if (curr === endId) {
      const steps = path.slice(1).map((s) => s.rel);
      return { path, label: describePath(steps, pMap[endId]?.gender) };
    }
    for (const edge of adj[curr] || []) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push([...path, { id: edge.to, rel: edge.rel }]);
      }
    }
  }
  return null;
}

function describePath(steps, targetGender) {
  const key = steps.join('>');
  const map = {
    spouse: targetGender === 'F' ? 'Wife (बायको)' : 'Husband (नवरा)',
    parent: targetGender === 'F' ? 'Mother (आई)' : 'Father (वडील)',
    child: targetGender === 'F' ? 'Daughter (मुलगी)' : 'Son (मुलगा)',
    'parent>parent': targetGender === 'F' ? 'Grandmother (आजी)' : 'Grandfather (आजोबा)',
    'child>child': targetGender === 'F' ? 'Granddaughter (नात)' : 'Grandson (नातू)',
    'parent>child': targetGender === 'F' ? 'Sister (बहीण)' : 'Brother (भाऊ)',
    'parent>parent>child': targetGender === 'F' ? 'Aunt (आत्या / मावशी)' : 'Uncle (काका / मामा)',
    'parent>parent>child>child': targetGender === 'F' ? 'Cousin Sister (चुलत/मामे/आते बहीण)' : 'Cousin Brother (चुलत/मामे/आते भाऊ)',
  };
  return map[key] || `${steps.length}-step relative (${steps.join(' → ')})`;
}

export default function App() {
  const [role, setRole] = useState(() => sessionStorage.getItem('ft_role') || null);
  const [editorName, setEditorName] = useState(() => localStorage.getItem('ft_editor') || '');
  const [passInput, setPassInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [data, setData] = useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_KEY);
      return saved ? JSON.parse(saved) : SEED_DATA;
    } catch {
      return SEED_DATA;
    }
  });
  const [photos, setPhotos] = useState({});
  const [syncStatus, setSyncStatus] = useState(HAS_FIREBASE ? 'Connecting...' : 'Local Mode');

  const [activeTab, setActiveTab] = useState('tree');
  const [focusId, setFocusId] = useState('p_tejas');
  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [relA, setRelA] = useState('p_tejas');
  const [relB, setRelB] = useState('p_priyadarshini');
  const [showHistory, setShowHistory] = useState(false);
  const [editModal, setEditModal] = useState(null);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef({ active: false, x: 0, y: 0 });
  const pinchRef = useRef({ dist: null, zoom: 1 });

  useEffect(() => {
    if (!HAS_FIREBASE || !role) return;
    let unsubGraph = null;
    let unsubPhotos = null;

    signInAnonymously(auth)
      .then(() => {
        unsubGraph = onSnapshot(doc(db, 'familyTree', 'main'), (snap) => {
          if (snap.exists()) {
            setData(snap.data());
            setSyncStatus('Live Sync');
          } else {
            setDoc(doc(db, 'familyTree', 'main'), SEED_DATA);
            setSyncStatus('Live Sync');
          }
        });
        unsubPhotos = onSnapshot(doc(db, 'familyTree', 'photos'), (snap) => {
          if (snap.exists()) setPhotos(snap.data());
        });
      })
      .catch(() => setSyncStatus('Local Fallback'));

    return () => {
      if (unsubGraph) unsubGraph();
      if (unsubPhotos) unsubPhotos();
    };
  }, [role]);

  const persistData = async (nextData) => {
    setData(nextData);
    localStorage.setItem(LOCAL_KEY, JSON.stringify(nextData));
    if (HAS_FIREBASE && db) {
      try {
        await setDoc(doc(db, 'familyTree', 'main'), nextData);
      } catch (e) {
        console.error('Firestore save failed:', e);
      }
    }
  };

  const persistPhoto = async (personId, dataUrl) => {
    const next = { ...photos, [personId]: dataUrl };
    setPhotos(next);
    if (HAS_FIREBASE && db) {
      try {
        await setDoc(doc(db, 'familyTree', 'photos'), { [personId]: dataUrl }, { merge: true });
      } catch (e) {
        console.error('Photo save failed:', e);
      }
    }
  };

  const handleUnlock = (e) => {
    e.preventDefault();
    const code = passInput.trim();
    if (code === ADMIN_PASSCODE) {
      setRole('admin');
      sessionStorage.setItem('ft_role', 'admin');
      setAuthError('');
    } else if (code === VIEW_PASSCODE) {
      setRole('viewer');
      sessionStorage.setItem('ft_role', 'viewer');
      setAuthError('');
    } else {
      setAuthError('Incorrect family passcode. Please try again.');
    }
  };

  // Derived maps
  const pMap = useMemo(() => Object.fromEntries(data.persons.map((p) => [p.id, p])), [data.persons]);
  const uMap = useMemo(() => Object.fromEntries(data.unions.map((u) => [u.id, u])), [data.unions]);

  const getSpouse = (pid) => {
    const u = data.unions.find((un) => (un.partnerIds || []).includes(pid) && un.partnerIds.length > 1);
    if (!u) return null;
    const otherId = u.partnerIds.find((id) => id !== pid);
    return { spouse: pMap[otherId] || null, union: u };
  };

  const getChildren = (pid) => {
    const myUnions = data.unions.filter((u) => (u.partnerIds || []).includes(pid)).map((u) => u.id);
    return data.persons.filter((p) => myUnions.includes(p.parentUnionId));
  };

  const getParents = (pid) => {
    const p = pMap[pid];
    if (!p?.parentUnionId || !uMap[p.parentUnionId]) return [];
    return (uMap[p.parentUnionId].partnerIds || []).map((id) => pMap[id]).filter(Boolean);
  };

  const getSiblings = (pid) => {
    const p = pMap[pid];
    if (!p?.parentUnionId) return [];
    return data.persons.filter((x) => x.parentUnionId === p.parentUnionId && x.id !== pid);
  };

  // Options for SearchableSelect across the app
  const personOptions = useMemo(
    () =>
      data.persons.map((p) => ({
        value: p.id,
        label: fullName(p),
        sublabel: [p.aliases?.[0] ? `"${p.aliases[0]}"` : '', p.city || p.dob?.slice(0, 4) || ''].filter(Boolean).join(' · '),
        searchText: [p.firstName, p.lastName, p.maidenName, p.city, ...(p.aliases || [])].filter(Boolean).join(' '),
      })),
    [data.persons]
  );

  const unionOptions = useMemo(
    () =>
      data.unions.map((u) => {
        const names = (u.partnerIds || []).map((id) => fullName(pMap[id])).filter(Boolean).join(' & ');
        return {
          value: u.id,
          label: names || u.id,
          sublabel: u.partnerIds?.length > 1 ? 'Couple' : 'Single parent',
          searchText: names,
        };
      }),
    [data.unions, pMap]
  );

  // Search results
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return data.persons
      .filter((p) =>
        [p.firstName, p.lastName, p.maidenName, p.city, p.occupation, ...(p.aliases || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 30);
  }, [searchQuery, data.persons]);

  const upcomingEvents = useMemo(() => {
    const list = [];
    data.persons.forEach((p) => {
      if (p.dob && p.isLiving !== false) {
        const days = getNextOccurrenceDays(p.dob);
        if (days !== null) list.push({ type: 'Birthday', label: fullName(p), date: p.dob, days, id: p.id });
      }
    });
    data.unions.forEach((u) => {
      if (u.anniversary) {
        const days = getNextOccurrenceDays(u.anniversary);
        const names = (u.partnerIds || []).map((id) => pMap[id]?.firstName).filter(Boolean).join(' & ');
        if (days !== null) list.push({ type: 'Anniversary', label: names, date: u.anniversary, days, id: u.id });
      }
    });
    return list.sort((a, b) => a.days - b.days);
  }, [data.persons, data.unions, pMap]);

  const relResult = useMemo(
    () => findRelationshipPath(data.persons, data.unions, relA, relB),
    [data.persons, data.unions, relA, relB]
  );

  // Admin Save Member (fixes spouse upgrade + supports linking spouse in edit mode)
  const handleSaveMember = (form) => {
    const who = editorName.trim() || 'Admin';
    const snapshot = { persons: data.persons, unions: data.unions };
    let nextPersons = [...data.persons];
    let nextUnions = [...data.unions];
    let targetId = form.id;

    if (editModal.mode === 'edit') {
      const { spouseId, anniversary, ...cleanPerson } = form;
      nextPersons = nextPersons.map((p) => (p.id === form.id ? { ...p, ...cleanPerson } : p));
    } else {
      targetId = `p_${Date.now()}`;
      const { spouseId, anniversary, ...cleanPerson } = form;
      nextPersons.push({ ...cleanPerson, id: targetId, parentUnionId: cleanPerson.parentUnionId || null });
    }

    if (form.spouseId && form.spouseId !== targetId) {
      const alreadyLinked = nextUnions.some(
        (u) => (u.partnerIds || []).includes(targetId) && (u.partnerIds || []).includes(form.spouseId)
      );
      if (!alreadyLinked) {
        const singleIdx = nextUnions.findIndex(
          (u) => u.partnerIds?.length === 1 && (u.partnerIds[0] === form.spouseId || u.partnerIds[0] === targetId)
        );
        if (singleIdx !== -1) {
          nextUnions[singleIdx] = {
            ...nextUnions[singleIdx],
            partnerIds: [form.spouseId, targetId],
            anniversary: form.anniversary || nextUnions[singleIdx].anniversary || '',
          };
        } else {
          nextUnions.push({
            id: `u_${Date.now()}`,
            partnerIds: [form.spouseId, targetId],
            anniversary: form.anniversary || '',
            status: 'married',
          });
        }
      }
    }

    const logEntry = {
      id: `log_${Date.now()}`,
      editor: who,
      action: `${editModal.mode === 'edit' ? 'Edited' : 'Added'} ${fullName(form)}`,
      time: new Date().toLocaleString('en-IN'),
      prev: snapshot,
    };

    persistData({
      persons: nextPersons,
      unions: nextUnions,
      auditLog: [logEntry, ...(data.auditLog || [])].slice(0, 30),
    });
    setEditModal(null);
  };

  const handleDeleteMember = (pid) => {
    const target = pMap[pid];
    if (!target || !window.confirm(`Delete ${fullName(target)} from the tree?`)) return;
    const snapshot = { persons: data.persons, unions: data.unions };
    const nextPersons = data.persons.filter((p) => p.id !== pid);
    const nextUnions = data.unions
      .map((u) => ({ ...u, partnerIds: (u.partnerIds || []).filter((id) => id !== pid) }))
      .filter((u) => u.partnerIds.length > 0);

    persistData({
      persons: nextPersons,
      unions: nextUnions,
      auditLog: [
        { id: `log_${Date.now()}`, editor: editorName || 'Admin', action: `Deleted ${fullName(target)}`, time: new Date().toLocaleString('en-IN'), prev: snapshot },
        ...(data.auditLog || []),
      ].slice(0, 30),
    });
    setSelectedId(null);
    if (focusId === pid && nextPersons[0]) setFocusId(nextPersons[0].id);
  };

  const handleUndo = (entry) => {
    if (!entry.prev) return;
    persistData({
      ...data,
      persons: entry.prev.persons,
      unions: entry.prev.unions,
      auditLog: data.auditLog.filter((l) => l.id !== entry.id),
    });
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sakhalkar-family-tree-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  const handleImportJSON = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (Array.isArray(parsed.persons) && Array.isArray(parsed.unions)) {
          persistData({ ...parsed, auditLog: data.auditLog || [] });
          alert(`Imported ${parsed.persons.length} relatives successfully.`);
        }
      } catch {
        alert('Invalid JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), zoom };
    } else if (e.touches.length === 1) {
      dragRef.current = { active: true, x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y };
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 2 && pinchRef.current.dist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const scale = Math.hypot(dx, dy) / pinchRef.current.dist;
      setZoom(Math.min(2, Math.max(0.45, pinchRef.current.zoom * scale)));
    } else if (e.touches.length === 1 && dragRef.current.active) {
      setPan({ x: e.touches[0].clientX - dragRef.current.x, y: e.touches[0].clientY - dragRef.current.y });
    }
  };

  // --- Passcode Gate ---
  if (!role) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-white to-teal-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl border border-stone-200 max-w-md w-full p-8">
          <div className="w-12 h-12 rounded-xl bg-teal-600 text-white flex items-center justify-center mb-4">
            <GitBranch className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-stone-900">Sakhalkar Family Tree</h1>
          <p className="text-stone-500 text-sm mt-1">
            Private digital archive connecting Sakhalkar, Patkar, Kamat, Tendulkar &amp; Sinkar families.
          </p>
          <form onSubmit={handleUnlock} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 uppercase mb-1">Family Passcode</label>
              <input
                type="password"
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder="Enter View or Admin passcode"
                className="w-full px-4 py-3 rounded-xl border border-stone-300 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                autoFocus
              />
            </div>
            {authError && <p className="text-sm text-rose-600">{authError}</p>}
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold transition flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" /> Unlock Tree
            </button>
          </form>
        </div>
      </div>
    );
  }

  const focusPerson = pMap[focusId] || data.persons[0];
  const parents = focusPerson ? getParents(focusPerson.id) : [];
  const grandparents = parents.flatMap((p) => getParents(p.id));
  const spouseInfo = focusPerson ? getSpouse(focusPerson.id) : null;
  const siblings = focusPerson ? getSiblings(focusPerson.id) : [];
  const children = focusPerson ? getChildren(focusPerson.id) : [];
  const selectedPerson = selectedId ? pMap[selectedId] : null;

  const PersonCard = ({ person, isFocus = false }) => {
    if (!person) return null;
    const avatar = photos[person.id];
    return (
      <div
        onClick={() => setSelectedId(person.id)}
        onDoubleClick={() => { setFocusId(person.id); setPan({ x: 0, y: 0 }); }}
        className={`cursor-pointer select-none rounded-2xl border p-3 w-48 transition shadow-sm hover:shadow-md bg-white ${
          isFocus ? 'ring-2 ring-teal-500 border-teal-500 bg-teal-50/40' : 'border-stone-200'
        }`}
      >
        <div className="flex items-center gap-3">
          {avatar ? (
            <img src={avatar} alt={person.firstName} className="w-10 h-10 rounded-full object-cover border" />
          ) : (
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm ${
              person.gender === 'F' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'
            }`}>
              {person.firstName?.[0] || '?'}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-semibold text-stone-900 text-sm truncate">{fullName(person)}</div>
            <div className="text-xs text-stone-500 truncate">
              {person.aliases?.[0] ? `"${person.aliases[0]}" · ` : ''}{person.city || '—'}
            </div>
          </div>
        </div>
        {!isFocus && (
          <button
            onClick={(e) => { e.stopPropagation(); setFocusId(person.id); setPan({ x: 0, y: 0 }); }}
            className="mt-2 w-full text-[11px] font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg py-1"
          >
            Center Tree Here
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-stone-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
            <GitBranch className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold leading-tight">Sakhalkar Family Tree</div>
            <div className="text-[11px] text-stone-500 flex items-center gap-2">
              <span>{data.persons.length} members</span>
              <span>•</span>
              <span className="text-teal-600 font-medium">{syncStatus}</span>
              {role === 'admin' && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">Admin</span>}
            </div>
          </div>
        </div>

        {/* Global Search */}
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, nickname, maiden name, city..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
          {searchResults.length > 0 && (
            <div className="absolute left-0 right-0 mt-1 bg-white rounded-xl shadow-lg border border-stone-200 max-h-64 overflow-y-auto z-50">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setFocusId(p.id);
                    setSelectedId(p.id);
                    setActiveTab('tree');
                    setSearchQuery('');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-teal-50 flex items-center justify-between text-sm border-b last:border-0 border-stone-100"
                >
                  <span className="font-medium">{fullName(p)}</span>
                  <span className="text-xs text-stone-400">{p.city || p.maidenName || ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {role === 'admin' && (
            <>
              <button
                onClick={() => setEditModal({ mode: 'add', person: { firstName: '', lastName: 'Sakhalkar', gender: 'M', isLiving: true } })}
                className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Add Member
              </button>
              <button onClick={() => setShowHistory(true)} title="Edit History" className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100">
                <History className="w-4 h-4" />
              </button>
              <button onClick={handleExportJSON} title="Backup JSON" className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100">
                <Download className="w-4 h-4" />
              </button>
              <label title="Import JSON" className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100 cursor-pointer">
                <Upload className="w-4 h-4" />
                <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
              </label>
            </>
          )}
        </div>
      </header>

      {/* Tabs */}
      <nav className="bg-white border-b border-stone-200 px-4 flex gap-1 overflow-x-auto">
        {[
          { id: 'tree', label: 'Tree Explorer', icon: GitBranch },
          { id: 'bigpicture', label: 'Big Picture (All Branches)', icon: Network },
          { id: 'relation', label: 'How Related?', icon: Share2 },
          { id: 'calendar', label: 'Birthdays & Anniversaries', icon: Calendar },
          { id: 'directory', label: 'Directory', icon: Users },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-3 text-sm font-medium border-b-2 flex items-center gap-2 whitespace-nowrap transition ${
              activeTab === t.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="flex-1 relative">
        {activeTab === 'tree' && (
          <div
            onMouseDown={(e) => { dragRef.current = { active: true, x: e.clientX - pan.x, y: e.clientY - pan.y }; }}
            onMouseMove={(e) => { if (dragRef.current.active) setPan({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y }); }}
            onMouseUp={() => { dragRef.current.active = false; }}
            onMouseLeave={() => { dragRef.current.active = false; }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => { dragRef.current.active = false; pinchRef.current.dist = null; }}
            className="w-full h-[calc(100vh-125px)] overflow-auto cursor-grab active:cursor-grabbing relative bg-[radial-gradient(#d6d3d1_1px,transparent_1px)] [background-size:20px_20px]"
          >
            <div className="fixed bottom-5 right-5 z-20 flex flex-col gap-1.5 bg-white p-1.5 rounded-xl shadow-md border border-stone-200">
              <button onClick={() => setZoom((z) => Math.min(2, z + 0.15))} className="p-2 hover:bg-stone-100 rounded-lg"><ZoomIn className="w-4 h-4" /></button>
              <button onClick={() => setZoom((z) => Math.max(0.45, z - 0.15))} className="p-2 hover:bg-stone-100 rounded-lg"><ZoomOut className="w-4 h-4" /></button>
              <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="p-2 hover:bg-stone-100 rounded-lg"><Maximize2 className="w-4 h-4" /></button>
            </div>

            <div
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'center top' }}
              className="pt-8 pb-28 px-4 flex flex-col items-center gap-7 transition-transform duration-75"
            >
              {grandparents.length > 0 && (
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-400">Grandparents</span>
                  <div className="flex flex-wrap justify-center gap-4">
                    {grandparents.map((gp) => <PersonCard key={gp.id} person={gp} />)}
                  </div>
                </div>
              )}

              {parents.length > 0 && (
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-400">Parents</span>
                  <div className="flex flex-wrap justify-center gap-4">
                    {parents.map((p) => <PersonCard key={p.id} person={p} />)}
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-teal-600">Focused Person</span>
                <div className="flex flex-wrap items-center justify-center gap-4">
                  <PersonCard person={focusPerson} isFocus />
                  {spouseInfo?.spouse && (
                    <>
                      <Heart className="w-5 h-5 text-rose-500 fill-rose-500" />
                      <PersonCard person={spouseInfo.spouse} />
                    </>
                  )}
                </div>
              </div>

              {children.length > 0 && (
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-teal-600">Children ({children.length})</span>
                  <div className="flex flex-wrap justify-center gap-4">
                    {children.map((c) => <PersonCard key={c.id} person={c} />)}
                  </div>
                </div>
              )}

              {siblings.length > 0 && (
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-400">Siblings ({siblings.length})</span>
                  <div className="flex flex-wrap justify-center gap-4">
                    {siblings.map((s) => <PersonCard key={s.id} person={s} />)}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Holistic Big Picture View */}
        {activeTab === 'bigpicture' && (
          <BigPictureView
            persons={data.persons}
            unions={data.unions}
            pMap={pMap}
            role={role}
            getSpouse={getSpouse}
            getChildren={getChildren}
            onFocus={(pid) => { setFocusId(pid); setActiveTab('tree'); setPan({ x: 0, y: 0 }); }}
            onEdit={(person) => {
              const sp = getSpouse(person.id);
              setEditModal({ mode: 'edit', person: { ...person, spouseId: sp?.spouse?.id || '', anniversary: sp?.union?.anniversary || '' } });
            }}
          />
        )}

        {/* Relationship Path Finder (Searchable!) */}
        {activeTab === 'relation' && (
          <div className="max-w-2xl mx-auto p-6 space-y-6">
            <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
              <h2 className="text-lg font-bold">How Are Two Relatives Connected?</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Person A</label>
                  <SearchableSelect
                    options={personOptions}
                    value={relA}
                    onChange={setRelA}
                    placeholder="Type a name..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Person B</label>
                  <SearchableSelect
                    options={personOptions}
                    value={relB}
                    onChange={setRelB}
                    placeholder="Type a name..."
                  />
                </div>
              </div>
              {relResult ? (
                <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 space-y-3">
                  <div className="text-teal-900 font-bold text-base">{relResult.label}</div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {relResult.path.map((step, idx) => (
                      <React.Fragment key={step.id}>
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-teal-200 font-medium">
                          {fullName(pMap[step.id])}
                        </span>
                        {idx < relResult.path.length - 1 && <span className="text-teal-600">→</span>}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-stone-500">Select two connected people to trace their relationship path.</p>
              )}
            </div>
          </div>
        )}

        {/* Calendar */}
        {activeTab === 'calendar' && (
          <div className="max-w-2xl mx-auto p-6 space-y-3">
            <h2 className="text-lg font-bold mb-2">Upcoming Birthdays &amp; Anniversaries</h2>
            {upcomingEvents.map((ev, i) => (
              <div key={`${ev.id}-${i}`} className="bg-white rounded-xl p-4 border border-stone-200 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-stone-900">{ev.label}</div>
                  <div className="text-xs text-stone-500">{ev.type} · {formatDate(ev.date)}</div>
                </div>
                <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                  ev.days === 0 ? 'bg-rose-100 text-rose-700' : 'bg-teal-50 text-teal-700'
                }`}>
                  {ev.days === 0 ? 'Today!' : `In ${ev.days}d`}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Directory */}
        {activeTab === 'directory' && (
          <div className="max-w-4xl mx-auto p-6 grid sm:grid-cols-2 md:grid-cols-3 gap-4">
            {data.persons.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className="bg-white rounded-xl p-4 border border-stone-200 hover:border-teal-400 cursor-pointer transition"
              >
                <div className="font-semibold">{fullName(p)}</div>
                <div className="text-xs text-stone-500 mt-1">{p.city || '—'} · {p.occupation || '—'}</div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Profile Drawer */}
      {selectedPerson && (
        <div className="fixed inset-0 bg-black/30 z-40 flex justify-end items-end sm:items-stretch" onClick={() => setSelectedId(null)}>
          <div className="bg-white w-full sm:w-96 rounded-t-2xl sm:rounded-none p-6 overflow-y-auto shadow-2xl space-y-5 max-h-[85vh] sm:max-h-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="relative">
                  {photos[selectedPerson.id] ? (
                    <img src={photos[selectedPerson.id]} alt="" className="w-14 h-14 rounded-full object-cover border" />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center font-bold text-xl">
                      {selectedPerson.firstName?.[0]}
                    </div>
                  )}
                  {role === 'admin' && (
                    <label className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-teal-600 text-white flex items-center justify-center cursor-pointer shadow">
                      <Camera className="w-3.5 h-3.5" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const webp = await compressImageToWebP(file);
                          persistPhoto(selectedPerson.id, webp);
                        }}
                      />
                    </label>
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-bold">{fullName(selectedPerson)}</h3>
                  {selectedPerson.maidenName && <p className="text-xs text-stone-500">Maiden: {selectedPerson.maidenName}</p>}
                </div>
              </div>
              <button onClick={() => setSelectedId(null)} className="p-1.5 rounded-lg hover:bg-stone-100"><X className="w-5 h-5" /></button>
            </div>

            <div className="space-y-2 text-sm text-stone-700">
              <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-stone-400" /> Born: {formatDate(selectedPerson.dob)}</div>
              {selectedPerson.city && <div className="flex items-center gap-2"><MapPin className="w-4 h-4 text-stone-400" /> {selectedPerson.city}</div>}
              {selectedPerson.education && <div className="flex items-center gap-2"><GraduationCap className="w-4 h-4 text-stone-400" /> {selectedPerson.education}</div>}
              {selectedPerson.occupation && <div className="flex items-center gap-2"><Briefcase className="w-4 h-4 text-stone-400" /> {selectedPerson.occupation}</div>}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => { setFocusId(selectedPerson.id); setActiveTab('tree'); setSelectedId(null); }}
                className="flex-1 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold"
              >
                Focus Tree Here
              </button>
              {role === 'admin' && (
                <>
                  <button
                    onClick={() => {
                      const sp = getSpouse(selectedPerson.id);
                      setEditModal({
                        mode: 'edit',
                        person: { ...selectedPerson, spouseId: sp?.spouse?.id || '', anniversary: sp?.union?.anniversary || '' },
                      });
                      setSelectedId(null);
                    }}
                    className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteMember(selectedPerson.id)}
                    className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {editModal && (
        <MemberModal
          modal={editModal}
          persons={data.persons}
          personOptions={personOptions}
          unionOptions={unionOptions}
          editorName={editorName}
          setEditorName={(v) => { setEditorName(v); localStorage.setItem('ft_editor', v); }}
          onClose={() => setEditModal(null)}
          onSave={handleSaveMember}
        />
      )}

      {/* Audit Log Drawer */}
      {showHistory && (
        <div className="fixed inset-0 bg-black/30 z-50 flex justify-end" onClick={() => setShowHistory(false)}>
          <div className="bg-white w-full max-w-md p-6 overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Edit History</h3>
              <button onClick={() => setShowHistory(false)}><X className="w-5 h-5" /></button>
            </div>
            {(data.auditLog || []).length === 0 && <p className="text-sm text-stone-500">No edits recorded yet.</p>}
            {(data.auditLog || []).map((entry) => (
              <div key={entry.id} className="p-3 rounded-xl border border-stone-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{entry.action}</div>
                  <div className="text-xs text-stone-500">By {entry.editor} · {entry.time}</div>
                </div>
                <button onClick={() => handleUndo(entry)} className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" /> Undo
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// --- Holistic Top-Down Big Picture View ---
function BigPictureView({ persons, unions, pMap, role, getSpouse, getChildren, onFocus, onEdit }) {
  const [filterText, setFilterText] = useState('');
  const [showIssuesOnly, setShowIssuesOnly] = useState(false);
  const [selectedRootId, setSelectedRootId] = useState('');
  const [expandAll, setExpandAll] = useState(false);

  // Compute root ancestors (no parentUnionId, has children) sorted by subtree size
  const { roots, issues } = useMemo(() => {
    const childCountCache = {};
    const countSubtree = (pid, seen = new Set()) => {
      if (seen.has(pid)) return 0;
      seen.add(pid);
      const kids = getChildren(pid);
      let total = 1;
      for (const k of kids) total += countSubtree(k.id, seen);
      return total;
    };

    const rootCandidates = [];
    const issueList = [];
    const nameCounts = {};
    persons.forEach((p) => {
      const k = fullName(p).toLowerCase();
      nameCounts[k] = (nameCounts[k] || 0) + 1;
    });

    persons.forEach((p) => {
      const sp = getSpouse(p.id)?.spouse;
      const kids = getChildren(p.id);
      const isRoot = !p.parentUnionId && (!sp || !sp.parentUnionId) && kids.length > 0;
      if (isRoot) {
        // Deduplicate couples: only include one partner as the root entry
        if (!sp || p.id < sp.id) {
          childCountCache[p.id] = countSubtree(p.id);
          rootCandidates.push({ person: p, spouse: sp, size: childCountCache[p.id] });
        }
      }
      const disconnected = !p.parentUnionId && !sp && kids.length === 0;
      const duplicate = nameCounts[fullName(p).toLowerCase()] > 1;
      if (disconnected || duplicate) {
        issueList.push({
          person: p,
          reasons: [disconnected ? 'Disconnected' : null, duplicate ? 'Duplicate name' : null].filter(Boolean),
        });
      }
    });

    rootCandidates.sort((a, b) => b.size - a.size);
    return { roots: rootCandidates, issues: issueList };
  }, [persons, unions]);

  const activeRoot = selectedRootId ? roots.find((r) => r.person.id === selectedRootId) : roots[0];

  const TreeBranchNode = ({ person, depth = 0, visited = new Set() }) => {
    const [open, setOpen] = useState(expandAll || depth < 2);
    useEffect(() => { setOpen(expandAll || depth < 2); }, [expandAll, depth]);

    if (!person || visited.has(person.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(person.id);

    const sp = getSpouse(person.id)?.spouse;
    if (sp) nextVisited.add(sp.id);
    const kids = getChildren(person.id);

    const q = filterText.trim().toLowerCase();
    const selfMatch = !q || fullName(person).toLowerCase().includes(q) || (sp && fullName(sp).toLowerCase().includes(q));

    return (
      <div className={depth > 0 ? 'ml-5 pl-3 border-l border-stone-200' : ''}>
        <div
          className={`flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg hover:bg-stone-100 text-sm ${
            q && selfMatch ? 'bg-amber-50' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {kids.length > 0 ? (
              <button onClick={() => setOpen((o) => !o)} className="p-0.5 text-stone-400 hover:text-stone-700">
                {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            ) : (
              <span className="w-5 inline-block" />
            )}
            <span className={`w-2 h-2 rounded-full shrink-0 ${person.gender === 'F' ? 'bg-rose-400' : 'bg-sky-400'}`} />
            <span className="font-medium text-stone-900 truncate">{fullName(person)}</span>
            {sp && (
              <span className="text-stone-500 truncate">
                &amp; <span className="text-stone-700">{fullName(sp)}</span>
              </span>
            )}
            {kids.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-stone-200/70 text-stone-600 shrink-0">
                {kids.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => onFocus(person.id)} className="text-xs px-2 py-1 rounded bg-teal-50 text-teal-700 hover:bg-teal-100">
              Focus
            </button>
            {role === 'admin' && (
              <button onClick={() => onEdit(person)} className="text-xs px-2 py-1 rounded border border-stone-200 hover:bg-white">
                Edit
              </button>
            )}
          </div>
        </div>
        {open && kids.length > 0 && (
          <div>
            {kids.map((k) => (
              <TreeBranchNode key={k.id} person={k} depth={depth + 1} visited={nextVisited} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4">
      <div className="bg-white rounded-2xl p-4 border border-stone-200 shadow-sm flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-[11px] font-semibold text-stone-500 uppercase mb-1">Top-Level Branch</label>
          <select
            value={activeRoot?.person.id || ''}
            onChange={(e) => setSelectedRootId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
          >
            {roots.map((r) => (
              <option key={r.person.id} value={r.person.id}>
                {fullName(r.person)}{r.spouse ? ` & ${fullName(r.spouse)}` : ''} ({r.size} people)
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[180px]">
          <label className="block text-[11px] font-semibold text-stone-500 uppercase mb-1">Highlight Name</label>
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter in tree..."
            className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
          />
        </div>

        <div className="flex items-end gap-2 pt-4">
          <button
            onClick={() => setExpandAll((e) => !e)}
            className="px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-50"
          >
            {expandAll ? 'Collapse' : 'Expand All'}
          </button>
          <button
            onClick={() => setShowIssuesOnly((s) => !s)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
              showIssuesOnly ? 'bg-amber-100 border-amber-400 text-amber-900' : 'border-stone-300 hover:bg-stone-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Issues ({issues.length})
          </button>
        </div>
      </div>

      {showIssuesOnly ? (
        <div className="bg-white rounded-2xl p-4 border border-stone-200 space-y-2">
          <h3 className="font-bold text-sm text-stone-700 mb-2">Disconnected or Duplicate Records ({issues.length})</h3>
          {issues.map(({ person, reasons }) => (
            <div key={person.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-stone-100 hover:bg-stone-50 text-sm">
              <div>
                <span className="font-semibold">{fullName(person)}</span>
                <span className="ml-2 text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">{reasons.join(' · ')}</span>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => onFocus(person.id)} className="text-xs px-2.5 py-1 rounded bg-teal-50 text-teal-700">Focus</button>
                {role === 'admin' && (
                  <button onClick={() => onEdit(person)} className="text-xs px-2.5 py-1 rounded border border-stone-200">Edit</button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl p-4 border border-stone-200 overflow-x-auto">
          {activeRoot ? (
            <TreeBranchNode person={activeRoot.person} />
          ) : (
            <p className="text-sm text-stone-500">No root branches found.</p>
          )}
        </div>
      )}
    </div>
  );
}

// --- Add / Edit Member Modal (with SearchableSelect) ---
function MemberModal({ modal, persons, personOptions, unionOptions, editorName, setEditorName, onClose, onSave }) {
  const [form, setForm] = useState(modal.person);

  const possibleDup = useMemo(() => {
    if (modal.mode === 'edit' || !form.firstName?.trim()) return null;
    const f = form.firstName.trim().toLowerCase();
    const l = (form.lastName || '').trim().toLowerCase();
    return persons.find((p) => p.firstName.toLowerCase() === f && (p.lastName || '').toLowerCase() === l);
  }, [form.firstName, form.lastName, modal.mode, persons]);

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">{modal.mode === 'edit' ? 'Edit Member' : 'Add Family Member'}</h3>
          <button onClick={onClose}><X className="w-5 h-5" /></button>
        </div>

        {possibleDup && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span><strong>{fullName(possibleDup)}</strong> already exists in the tree.</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-sm">
          <input placeholder="First Name *" value={form.firstName || ''} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <input placeholder="Last Name" value={form.lastName || ''} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <input placeholder="Maiden Name (optional)" value={form.maidenName || ''} onChange={(e) => setForm({ ...form, maidenName: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <select value={form.gender || 'M'} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="px-3 py-2 rounded-xl border">
            <option value="M">Male</option>
            <option value="F">Female</option>
          </select>
          <input type="date" value={form.dob || ''} onChange={(e) => setForm({ ...form, dob: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <input placeholder="City" value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <input placeholder="Education" value={form.education || ''} onChange={(e) => setForm({ ...form, education: e.target.value })} className="px-3 py-2 rounded-xl border" />
          <input placeholder="Occupation" value={form.occupation || ''} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="px-3 py-2 rounded-xl border" />
        </div>

        <div className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Parents (Union)</label>
            <SearchableSelect
              options={unionOptions}
              value={form.parentUnionId || ''}
              onChange={(v) => setForm({ ...form, parentUnionId: v || null })}
              placeholder="Search parents by name..."
              emptyLabel="— None / Root —"
              allowEmpty
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Married To (optional)</label>
            <SearchableSelect
              options={personOptions}
              value={form.spouseId || ''}
              onChange={(v) => setForm({ ...form, spouseId: v })}
              placeholder="Search spouse by name..."
              emptyLabel="— None —"
              allowEmpty
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Your Name (for Edit History)</label>
            <input placeholder="e.g. Tejas" value={editorName} onChange={(e) => setEditorName(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
          </div>
        </div>

        <button
          disabled={!form.firstName?.trim()}
          onClick={() => onSave(form)}
          className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" /> Save Member
        </button>
      </div>
    </div>
  );
}

