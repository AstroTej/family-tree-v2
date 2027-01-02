import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search, Users, Calendar, GitBranch, Plus, Edit3, Trash2, Lock,
  ZoomIn, ZoomOut, Maximize2, Download, Upload, History, RotateCcw,
  X, Camera, Heart, MapPin, Briefcase, GraduationCap, AlertTriangle,
  Check, Share2, Network, ChevronRight, ChevronDown, ChevronsUpDown,
  Inbox, UserPlus, CheckCircle2, XCircle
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
const LOCAL_SUGGESTIONS_KEY = 'sakhalkar_family_suggestions_v2_1';

const getViewerClientId = () => {
  let id = localStorage.getItem('ft_viewer_id');
  if (!id) {
    id = `v_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem('ft_viewer_id', id);
  }
  return id;
};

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

// --- Pure Mutation Engine (used for Admin Save, Viewer Local Preview, and Admin Approval) ---
function applyMutation(baseData, mutation, editorLabel = 'Admin', recordAudit = true) {
  const { mode, form, newPersonId, addChildForId, addParentForId } = mutation;
  const snapshot = { persons: baseData.persons, unions: baseData.unions };
  let nextPersons = [...baseData.persons];
  let nextUnions = [...baseData.unions];
  let targetId = form.id || newPersonId || `p_${Date.now()}`;

  const { spouseId, anniversary, ...cleanPerson } = form;

  // If adding a child for someone who doesn't have a union yet, create one
  let resolvedParentUnionId = cleanPerson.parentUnionId || null;
  if (mode === 'add' && addChildForId && !resolvedParentUnionId) {
    const existingUnion =
      nextUnions.find((u) => (u.partnerIds || []).includes(addChildForId) && u.partnerIds.length > 1) ||
      nextUnions.find((u) => (u.partnerIds || []).includes(addChildForId));
    if (existingUnion) {
      resolvedParentUnionId = existingUnion.id;
    } else {
      const newUid = `u_c_${targetId}`;
      nextUnions.push({ id: newUid, partnerIds: [addChildForId], anniversary: '', status: 'married' });
      resolvedParentUnionId = newUid;
    }
  }

  if (mode === 'edit') {
    nextPersons = nextPersons.map((p) => (p.id === targetId ? { ...p, ...cleanPerson, parentUnionId: resolvedParentUnionId } : p));
  } else {
    nextPersons.push({ ...cleanPerson, id: targetId, parentUnionId: resolvedParentUnionId });
  }

  // If adding a parent for a specific child, link the child to this parent's union
  if (mode === 'add' && addParentForId) {
    const child = nextPersons.find((p) => p.id === addParentForId);
    if (child) {
      if (child.parentUnionId) {
        const uIdx = nextUnions.findIndex((u) => u.id === child.parentUnionId);
        if (uIdx !== -1 && !(nextUnions[uIdx].partnerIds || []).includes(targetId)) {
          nextUnions[uIdx] = {
            ...nextUnions[uIdx],
            partnerIds: [...(nextUnions[uIdx].partnerIds || []), targetId],
          };
        }
      } else {
        const newUid = `u_p_${targetId}`;
        nextUnions.push({ id: newUid, partnerIds: [targetId], anniversary: '', status: 'married' });
        nextPersons = nextPersons.map((p) => (p.id === addParentForId ? { ...p, parentUnionId: newUid } : p));
      }
    }
  }

  // Link spouse (upgrades 1-person union instead of creating duplicates)
  if (spouseId && spouseId !== targetId) {
    const alreadyLinked = nextUnions.some(
      (u) => (u.partnerIds || []).includes(targetId) && (u.partnerIds || []).includes(spouseId)
    );
    if (!alreadyLinked) {
      const singleIdx = nextUnions.findIndex(
        (u) => u.partnerIds?.length === 1 && (u.partnerIds[0] === spouseId || u.partnerIds[0] === targetId)
      );
      if (singleIdx !== -1) {
        nextUnions[singleIdx] = {
          ...nextUnions[singleIdx],
          partnerIds: [spouseId, targetId],
          anniversary: anniversary || nextUnions[singleIdx].anniversary || '',
        };
      } else {
        nextUnions.push({
          id: `u_s_${targetId}`,
          partnerIds: [spouseId, targetId],
          anniversary: anniversary || '',
          status: 'married',
        });
      }
    }
  }

  const nextAudit = recordAudit
    ? [
        {
          id: `log_${Date.now()}`,
          editor: editorLabel,
          action: `${mode === 'edit' ? 'Edited' : 'Added'} ${fullName(form)}`,
          time: new Date().toLocaleString('en-IN'),
          prev: snapshot,
        },
        ...(baseData.auditLog || []),
      ].slice(0, 30)
    : baseData.auditLog || [];

  return { persons: nextPersons, unions: nextUnions, auditLog: nextAudit };
}

// --- Reusable Searchable Dropdown ---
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
          </div>
        </div>
      )}
    </div>
  );
}

// --- Relationship Path Finder (BFS) ---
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
      return { path, label: describePath(path, pMap) };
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

function describePath(path, pMap) {
  const steps = path.slice(1).map((s) => s.rel);
  const key = steps.join('>');
  const start = pMap[path[0].id];
  const target = pMap[path[path.length - 1].id];
  const gStart = start?.gender || 'M';
  const gTarget = target?.gender || 'M';
  const gAt = (idx) => pMap[path[idx]?.id]?.gender || 'M';
  const isF = gTarget === 'F';

  // --- 1-step ---
  if (key === 'spouse') return isF ? 'Wife (बायको)' : 'Husband (नवरा)';
  if (key === 'parent') return isF ? 'Mother (आई)' : 'Father (वडील)';
  if (key === 'child') return isF ? 'Daughter (मुलगी)' : 'Son (मुलगा)';

  // --- 2-step ---
  if (key === 'parent>parent') {
    const viaMother = gAt(1) === 'F';
    if (viaMother) return isF ? 'Maternal Grandmother (आजी · आजोळची)' : 'Maternal Grandfather (आजोबा · आजोळचे)';
    return isF ? 'Paternal Grandmother (आजी · वडिलांची आई)' : 'Paternal Grandfather (आजोबा · वडिलांचे वडील)';
  }
  if (key === 'child>child') return isF ? 'Granddaughter (नात)' : 'Grandson (नातू)';
  if (key === 'parent>child') return isF ? 'Sister (बहीण)' : 'Brother (भाऊ)';
  if (key === 'spouse>parent') return isF ? 'Mother-in-law (सासू)' : 'Father-in-law (सासरे)';
  if (key === 'child>spouse') return isF ? 'Daughter-in-law (सून)' : 'Son-in-law (जावई)';

  // --- 3-step ---
  if (key === 'parent>parent>parent') return isF ? 'Great-Grandmother (पणजी)' : 'Great-Grandfather (पणजोबा)';
  if (key === 'child>child>child') return isF ? 'Great-Granddaughter (पणती)' : 'Great-Grandson (पणतू)';

  // Uncles & Aunts (Exact Marathi lineage)
  if (key === 'parent>parent>child') {
    const viaMother = gAt(1) === 'F';
    if (viaMother) return isF ? 'Maternal Aunt (मावशी)' : 'Maternal Uncle (मामा)';
    return isF ? 'Paternal Aunt (आत्या)' : 'Paternal Uncle (काका)';
  }

  // Nephews & Nieces
  if (key === 'parent>child>child') {
    const viaSister = gAt(2) === 'F';
    if (viaSister) return isF ? "Sister's Daughter (भाची)" : "Sister's Son (भाचा)";
    return isF ? "Brother's Daughter (पुतणी)" : "Brother's Son (पुतण्या)";
  }

  // Sibling's spouse
  if (key === 'parent>child>spouse') {
    return isF ? "Brother's Wife (वहिनी)" : "Sister's Husband (मेहुणे / भावोजी)";
  }

  // Spouse's sibling
  if (key === 'spouse>parent>child') {
    if (gStart === 'F') return isF ? "Husband's Sister (नणंद)" : "Husband's Brother (दीर)";
    return isF ? "Wife's Sister (मेहुणी)" : "Wife's Brother (मेहुणा)";
  }

  // --- 4-step ---
  // First Cousins (Exact चुलत / आते / मामे / मावस)
  if (key === 'parent>parent>child>child') {
    const parentIsMother = gAt(1) === 'F';
    const auntUncleIsFemale = gAt(3) === 'F';
    if (!parentIsMother && !auntUncleIsFemale) {
      return isF ? 'Paternal Cousin Sister (चुलत बहीण)' : 'Paternal Cousin Brother (चुलत भाऊ)';
    }
    if (!parentIsMother && auntUncleIsFemale) {
      return isF ? 'Paternal Cousin Sister (आतेबहीण)' : 'Paternal Cousin Brother (आतेभाऊ)';
    }
    if (parentIsMother && !auntUncleIsFemale) {
      return isF ? 'Maternal Cousin Sister (मामेबहीण)' : 'Maternal Cousin Brother (मामेभाऊ)';
    }
    return isF ? 'Maternal Cousin Sister (मावसबहीण)' : 'Maternal Cousin Brother (मावसभाऊ)';
  }

  // Uncle/Aunt's Spouse (काकू / मामी / आत्याचे पती / मावशीचे पती)
  if (key === 'parent>parent>child>spouse') {
    const parentIsMother = gAt(1) === 'F';
    const auntUncleIsFemale = gAt(3) === 'F';
    if (!parentIsMother && !auntUncleIsFemale) return 'Paternal Aunt (काकू)';
    if (!parentIsMother && auntUncleIsFemale) return 'Uncle (आत्याचे पती)';
    if (parentIsMother && !auntUncleIsFemale) return 'Maternal Aunt (मामी)';
    return 'Uncle (मावशीचे पती / काका)';
  }

  // --- Distant / Extended Relatives (Marathi-friendly summary) ---
  const upCount = steps.filter((s) => s === 'parent').length;
  const downCount = steps.filter((s) => s === 'child').length;
  const spouseCount = steps.filter((s) => s === 'spouse').length;
  const genDiff = upCount - downCount; // >0 means target is older generation

  // Pure bloodline distant cousins (no spouse hops)
  if (spouseCount === 0 && upCount >= 2 && downCount >= 2) {
    const side = gAt(1) === 'F' ? 'आजोळच्या बाजूचे' : 'वडिलांच्या बाजूचे';
    if (upCount === 3 && downCount === 3) {
      return isF ? `Second Cousin Sister (दुरची चुलत बहीण · ${side})` : `Second Cousin Brother (दुरचा चुलत भाऊ · ${side})`;
    }
    if (genDiff === 0) {
      return isF ? `Distant Cousin Sister (दुरची बहीण · ${side})` : `Distant Cousin Brother (दुरचा भाऊ · ${side})`;
    }
    if (genDiff > 0) {
      return `Distant Elder Relative (${side} · ${genDiff} पिढी वर)`;
    }
    return `Distant Younger Relative (${side} · ${Math.abs(genDiff)} पिढी खाली)`;
  }

  // Extended / In-law distant relatives
  let sideLabel = 'नातेवाईक';
  if (steps[0] === 'spouse') sideLabel = 'सासरच्या बाजूचे नातेवाईक';
  else if (steps[0] === 'parent') sideLabel = gAt(1) === 'F' ? 'आजोळच्या बाजूचे नातेवाईक' : 'वडिलांच्या बाजूचे नातेवाईक';
  else if (steps[0] === 'child') sideLabel = 'पुढच्या पिढीतील नातेवाईक';

  const genLabel =
    genDiff === 0
      ? 'समान पिढी'
      : genDiff > 0
      ? `${genDiff} पिढी वर`
      : `${Math.abs(genDiff)} पिढी खाली`;

  const viaMarriage = spouseCount > 0 && steps[0] !== 'spouse' ? ' · लग्नसंबंधाने' : '';
  return `Extended Relative (${sideLabel}${viaMarriage} · ${genLabel})`;
}

export default function App() {
  const [role, setRole] = useState(() => sessionStorage.getItem('ft_role') || null);
  const [editorName, setEditorName] = useState(() => localStorage.getItem('ft_editor') || '');
  const [passInput, setPassInput] = useState('');
  const [authError, setAuthError] = useState('');
  const myViewerId = useMemo(() => getViewerClientId(), []);

  const [data, setData] = useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_KEY);
      return saved ? JSON.parse(saved) : SEED_DATA;
    } catch {
      return SEED_DATA;
    }
  });
  const [suggestions, setSuggestions] = useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_SUGGESTIONS_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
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
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editModal, setEditModal] = useState(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef({ active: false, x: 0, y: 0 });
  const pinchRef = useRef({ dist: null, zoom: 1 });

  useEffect(() => {
    if (!HAS_FIREBASE || !role) return;
    let unsubGraph = null;
    let unsubPhotos = null;
    let unsubSuggestions = null;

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
        unsubSuggestions = onSnapshot(doc(db, 'familyTree', 'suggestions'), (snap) => {
          if (snap.exists() && Array.isArray(snap.data().items)) {
            setSuggestions(snap.data().items);
          }
        });
      })
      .catch(() => setSyncStatus('Local Fallback'));

    return () => {
      if (unsubGraph) unsubGraph();
      if (unsubPhotos) unsubPhotos();
      if (unsubSuggestions) unsubSuggestions();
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

  const persistSuggestions = async (nextItems) => {
    setSuggestions(nextItems);
    localStorage.setItem(LOCAL_SUGGESTIONS_KEY, JSON.stringify(nextItems));
    if (HAS_FIREBASE && db) {
      try {
        await setDoc(doc(db, 'familyTree', 'suggestions'), { items: nextItems });
      } catch (e) {
        console.error('Suggestions save failed:', e);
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

  // For Viewers: overlay their OWN pending suggestions onto the live tree so they can see their edits immediately
  const myPendingSuggestions = useMemo(
    () => (role === 'viewer' ? suggestions.filter((s) => s.viewerId === myViewerId) : []),
    [role, suggestions, myViewerId]
  );

  const effectiveData = useMemo(() => {
    if (role !== 'viewer' || myPendingSuggestions.length === 0) return data;
    return myPendingSuggestions.reduce(
      (acc, sug) => applyMutation(acc, sug.mutation, sug.submittedBy, false),
      data
    );
  }, [data, role, myPendingSuggestions]);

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

  // Derived maps (using effectiveData so viewers see their own pending edits)
  const pMap = useMemo(() => Object.fromEntries(effectiveData.persons.map((p) => [p.id, p])), [effectiveData.persons]);
  const uMap = useMemo(() => Object.fromEntries(effectiveData.unions.map((u) => [u.id, u])), [effectiveData.unions]);

  const getSpouse = (pid) => {
    const u = effectiveData.unions.find((un) => (un.partnerIds || []).includes(pid) && un.partnerIds.length > 1);
    if (!u) return null;
    const otherId = u.partnerIds.find((id) => id !== pid);
    return { spouse: pMap[otherId] || null, union: u };
  };

  const getChildren = (pid) => {
    const myUnions = effectiveData.unions.filter((u) => (u.partnerIds || []).includes(pid)).map((u) => u.id);
    return effectiveData.persons.filter((p) => myUnions.includes(p.parentUnionId));
  };

  const getParents = (pid) => {
    const p = pMap[pid];
    if (!p?.parentUnionId || !uMap[p.parentUnionId]) return [];
    return (uMap[p.parentUnionId].partnerIds || []).map((id) => pMap[id]).filter(Boolean);
  };

  const getSiblings = (pid) => {
    const p = pMap[pid];
    if (!p?.parentUnionId) return [];
    return effectiveData.persons.filter((x) => x.parentUnionId === p.parentUnionId && x.id !== pid);
  };

  // Quick-Add Related Person helpers
  const openAddChild = (person) => {
    const sp = getSpouse(person.id);
    const father = person.gender === 'M' ? person : sp?.spouse?.gender === 'M' ? sp.spouse : person;
    const existingUnion =
      effectiveData.unions.find((u) => (u.partnerIds || []).includes(person.id) && u.partnerIds.length > 1) ||
      effectiveData.unions.find((u) => (u.partnerIds || []).includes(person.id));
    setEditModal({
      mode: 'add',
      title: `Add Child of ${fullName(person)}`,
      addChildForId: person.id,
      person: {
        firstName: '',
        lastName: father?.lastName || '',
        gender: 'M',
        isLiving: true,
        parentUnionId: existingUnion?.id || '',
      },
    });
  };

  const openAddSpouse = (person) => {
    setEditModal({
      mode: 'add',
      title: `Add Spouse of ${fullName(person)}`,
      person: {
        firstName: '',
        lastName: '',
        gender: person.gender === 'M' ? 'F' : 'M',
        isLiving: true,
        spouseId: person.id,
      },
    });
  };

  const openAddParent = (person) => {
    const existingParents = getParents(person.id);
    const defaultGender = existingParents[0]?.gender === 'M' ? 'F' : 'M';
    setEditModal({
      mode: 'add',
      title: `Add Parent of ${fullName(person)}`,
      addParentForId: person.id,
      person: {
        firstName: '',
        lastName: defaultGender === 'M' ? person.lastName || '' : '',
        gender: defaultGender,
        isLiving: true,
      },
    });
  };

  const personOptions = useMemo(
    () =>
      effectiveData.persons.map((p) => ({
        value: p.id,
        label: fullName(p),
        sublabel: [p.aliases?.[0] ? `"${p.aliases[0]}"` : '', p.city || p.dob?.slice(0, 4) || ''].filter(Boolean).join(' · '),
        searchText: [p.firstName, p.lastName, p.maidenName, p.city, ...(p.aliases || [])].filter(Boolean).join(' '),
      })),
    [effectiveData.persons]
  );

  const unionOptions = useMemo(
    () =>
      effectiveData.unions.map((u) => {
        const names = (u.partnerIds || []).map((id) => fullName(pMap[id])).filter(Boolean).join(' & ');
        return {
          value: u.id,
          label: names || u.id,
          sublabel: u.partnerIds?.length > 1 ? 'Couple' : 'Single parent',
          searchText: names,
        };
      }),
    [effectiveData.unions, pMap]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return effectiveData.persons
      .filter((p) =>
        [p.firstName, p.lastName, p.maidenName, p.city, p.occupation, ...(p.aliases || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 30);
  }, [searchQuery, effectiveData.persons]);

  const upcomingEvents = useMemo(() => {
    const list = [];
    effectiveData.persons.forEach((p) => {
      if (p.dob && p.isLiving !== false) {
        const days = getNextOccurrenceDays(p.dob);
        if (days !== null) list.push({ type: 'Birthday', label: fullName(p), date: p.dob, days, id: p.id });
      }
    });
    effectiveData.unions.forEach((u) => {
      if (u.anniversary) {
        const days = getNextOccurrenceDays(u.anniversary);
        const names = (u.partnerIds || []).map((id) => pMap[id]?.firstName).filter(Boolean).join(' & ');
        if (days !== null) list.push({ type: 'Anniversary', label: names, date: u.anniversary, days, id: u.id });
      }
    });
    return list.sort((a, b) => a.days - b.days);
  }, [effectiveData.persons, effectiveData.unions, pMap]);

  const relResult = useMemo(
    () => findRelationshipPath(effectiveData.persons, effectiveData.unions, relA, relB),
    [effectiveData.persons, effectiveData.unions, relA, relB]
  );

  // Save Member (Admin publishes live; Viewer submits suggestion + sees local preview)
  const handleSaveMember = (form) => {
    const who = editorName.trim() || (role === 'admin' ? 'Admin' : 'Family Member');
    const mutation = {
      mode: editModal.mode,
      form,
      newPersonId: editModal.mode === 'add' ? `p_${Date.now()}` : form.id,
      addChildForId: editModal.addChildForId || null,
      addParentForId: editModal.addParentForId || null,
    };

    if (role === 'admin') {
      const nextData = applyMutation(data, mutation, who, true);
      persistData(nextData);
    } else {
      const suggestion = {
        id: `sug_${Date.now()}`,
        viewerId: myViewerId,
        submittedBy: who,
        time: new Date().toLocaleString('en-IN'),
        summary: editModal.title
          ? `${editModal.title}: ${fullName(form)}`
          : `${editModal.mode === 'edit' ? 'Edit' : 'Add'} ${fullName(form)}`,
        mutation,
      };
      persistSuggestions([suggestion, ...suggestions]);
    }
    setEditModal(null);
  };

  const handleApproveSuggestion = (sug) => {
    const nextData = applyMutation(data, sug.mutation, `${sug.submittedBy} (Approved by ${editorName || 'Admin'})`, true);
    persistData(nextData);
    persistSuggestions(suggestions.filter((s) => s.id !== sug.id));
  };

  const handleRejectSuggestion = (sugId) => {
    persistSuggestions(suggestions.filter((s) => s.id !== sugId));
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
    a.download = `Sakhalkar-Extended-Family-Tree-${new Date().toISOString().slice(0, 10)}.json`;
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
          <h1 className="text-2xl font-bold text-stone-900">Sakhalkar & Extended Family Tree</h1>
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

  const focusPerson = pMap[focusId] || effectiveData.persons[0];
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
      {/* Viewer Pending Banner */}
      {role === 'viewer' && myPendingSuggestions.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
          <span>
            You have <strong>{myPendingSuggestions.length}</strong> suggested edit(s) visible in your preview — awaiting Admin approval to go public.
          </span>
          <button
            onClick={() => setShowSuggestions(true)}
            className="font-semibold underline hover:text-amber-700 shrink-0"
          >
            View My Suggestions
          </button>
        </div>
      )}

      {/* Top Bar */}
      <header className="bg-white border-b border-stone-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
            <GitBranch className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold leading-tight">Sakhalkar & Extended Family Tree</div>
            <div className="text-[11px] text-stone-500 flex items-center gap-2">
              <span>{effectiveData.persons.length} members</span>
              <span>•</span>
              <span className="text-teal-600 font-medium">{syncStatus}</span>
              {role === 'admin' ? (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">Admin</span>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 font-medium">Viewer</span>
              )}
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
          <button
            onClick={() => setEditModal({ mode: 'add', person: { firstName: '', lastName: 'Sakhalkar', gender: 'M', isLiving: true } })}
            className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> {role === 'admin' ? 'Add Member' : 'Suggest Member'}
          </button>

          {role === 'admin' && (
            <>
              <button
                onClick={() => setShowSuggestions(true)}
                title="Review Viewer Suggestions"
                className="relative p-2 rounded-xl border border-stone-200 hover:bg-stone-100"
              >
                <Inbox className="w-4 h-4" />
                {suggestions.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {suggestions.length}
                  </span>
                )}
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

              {/* Focused Person + Quick Add Related Bar */}
              {focusPerson && (
                <div className="flex flex-col items-center gap-2.5">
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
                  {/* Quick-Add Related Buttons */}
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                    <button
                      onClick={() => openAddChild(focusPerson)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-teal-700 hover:bg-teal-50 text-xs font-semibold flex items-center gap-1 shadow-xs"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> + Child
                    </button>
                    {!spouseInfo?.spouse && (
                      <button
                        onClick={() => openAddSpouse(focusPerson)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 shadow-xs"
                      >
                        <Heart className="w-3.5 h-3.5" /> + Spouse
                      </button>
                    )}
                    {parents.length < 2 && (
                      <button
                        onClick={() => openAddParent(focusPerson)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 text-xs font-semibold flex items-center gap-1 shadow-xs"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> + Parent
                      </button>
                    )}
                  </div>
                </div>
              )}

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

        {activeTab === 'bigpicture' && (
          <BigPictureView
            persons={effectiveData.persons}
            unions={effectiveData.unions}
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

        {activeTab === 'relation' && (
          <div className="w-full px-4 sm:px-6 py-5 space-y-5">
            <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold">How Are Two Relatives Connected?</h2>
                <button
                  type="button"
                  onClick={() => { setRelA(relB); setRelB(relA); }}
                  className="px-3 py-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-xs font-semibold text-stone-700"
                >
                  Swap A ↔ B
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Person A</label>
                  <SearchableSelect options={personOptions} value={relA} onChange={setRelA} placeholder="Type a name..." />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">Person B</label>
                  <SearchableSelect options={personOptions} value={relB} onChange={setRelB} placeholder="Type a name..." />
                </div>
              </div>
              {relResult ? (
                <RelationshipDiagram
                  relResult={relResult}
                  pMap={pMap}
                  getSpouse={getSpouse}
                  onSelect={(pid) => { setFocusId(pid); setActiveTab('tree'); setPan({ x: 0, y: 0 }); }}
                />
              ) : (
                <p className="text-sm text-stone-500">Select two connected people to trace their relationship path.</p>
              )}
            </div>
          </div>
        )}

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

        {activeTab === 'directory' && (
          <div className="max-w-4xl mx-auto p-6 grid sm:grid-cols-2 md:grid-cols-3 gap-4">
            {effectiveData.persons.map((p) => (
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

            {/* Quick Add Related from Drawer */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={() => { openAddChild(selectedPerson); setSelectedId(null); }} className="px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-700 text-xs font-semibold">+ Add Child</button>
              {!getSpouse(selectedPerson.id)?.spouse && (
                <button onClick={() => { openAddSpouse(selectedPerson); setSelectedId(null); }} className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">+ Add Spouse</button>
              )}
              {getParents(selectedPerson.id).length < 2 && (
                <button onClick={() => { openAddParent(selectedPerson); setSelectedId(null); }} className="px-2.5 py-1.5 rounded-lg bg-stone-100 text-stone-700 text-xs font-semibold">+ Add Parent</button>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => { setFocusId(selectedPerson.id); setActiveTab('tree'); setSelectedId(null); }}
                className="flex-1 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold"
              >
                Focus Tree Here
              </button>
              <button
                onClick={() => {
                  const sp = getSpouse(selectedPerson.id);
                  setEditModal({
                    mode: 'edit',
                    person: { ...selectedPerson, spouseId: sp?.spouse?.id || '', anniversary: sp?.union?.anniversary || '' },
                  });
                  setSelectedId(null);
                }}
                title={role === 'admin' ? 'Edit Member' : 'Suggest Edit'}
                className="px-3 py-2 rounded-xl border border-stone-200 hover:bg-stone-100 text-xs font-semibold flex items-center gap-1"
              >
                <Edit3 className="w-4 h-4" /> {role === 'admin' ? '' : 'Suggest'}
              </button>
              {role === 'admin' && (
                <button
                  onClick={() => handleDeleteMember(selectedPerson.id)}
                  className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit / Suggest Modal */}
      {editModal && (
        <MemberModal
          modal={editModal}
          role={role}
          persons={effectiveData.persons}
          personOptions={personOptions}
          unionOptions={unionOptions}
          editorName={editorName}
          setEditorName={(v) => { setEditorName(v); localStorage.setItem('ft_editor', v); }}
          onClose={() => setEditModal(null)}
          onSave={handleSaveMember}
        />
      )}

      {/* Suggestions Review Drawer (Admin approves/rejects; Viewer views/cancels own) */}
      {showSuggestions && (
        <div className="fixed inset-0 bg-black/30 z-50 flex justify-end" onClick={() => setShowSuggestions(false)}>
          <div className="bg-white w-full max-w-md p-6 overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">
                {role === 'admin' ? `Pending Suggestions (${suggestions.length})` : `My Pending Suggestions (${myPendingSuggestions.length})`}
              </h3>
              <button onClick={() => setShowSuggestions(false)}><X className="w-5 h-5" /></button>
            </div>
            {(role === 'admin' ? suggestions : myPendingSuggestions).length === 0 && (
              <p className="text-sm text-stone-500">No pending suggestions.</p>
            )}
            {(role === 'admin' ? suggestions : myPendingSuggestions).map((sug) => (
              <div key={sug.id} className="p-3.5 rounded-xl border border-stone-200 space-y-2">
                <div className="text-sm font-semibold text-stone-900">{sug.summary}</div>
                <div className="text-xs text-stone-500">Suggested by {sug.submittedBy} · {sug.time}</div>
                <div className="flex gap-2 pt-1">
                  {role === 'admin' ? (
                    <>
                      <button
                        onClick={() => handleApproveSuggestion(sug)}
                        className="flex-1 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Publish
                      </button>
                      <button
                        onClick={() => handleRejectSuggestion(sug.id)}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => handleRejectSuggestion(sug.id)}
                      className="px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 text-xs font-semibold"
                    >
                      Withdraw Suggestion
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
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

// --- Pictorial Hierarchy for How Related? ---
function RelationshipDiagram({ relResult, pMap, getSpouse, onSelect }) {
  const { path, label } = relResult;

  // 1. Assign strict generation (row) and horizontal column (col) to every node
  const rawNodes = [];
  let gen = 0;
  let col = 0;
  let prevDir = null; // 'up' | 'down'

  path.forEach((step, idx) => {
    if (idx > 0) {
      if (step.rel === 'parent') {
        gen -= 1;
        if (prevDir === 'down') col += 1;
        prevDir = 'up';
      } else if (step.rel === 'child') {
        gen += 1;
        if (prevDir === 'up') col += 1;
        prevDir = 'down';
      } else if (step.rel === 'spouse') {
        col += 1;
        prevDir = null;
      }
    }
    rawNodes.push({ id: step.id, rel: step.rel, gen, col, idx });
  });

  // 2. Normalize generations so oldest ancestor is always Row 0 (top)
  const minGen = Math.min(...rawNodes.map((n) => n.gen));
  const nodes = rawNodes.map((n) => ({ ...n, row: n.gen - minGen }));

  // Avoid any cell collision (same row & col) by nudging column right
  const occupied = new Set();
  nodes.forEach((n) => {
    while (occupied.has(`${n.row},${n.col}`)) n.col += 1;
    occupied.add(`${n.row},${n.col}`);
  });

  const maxRow = Math.max(...nodes.map((n) => n.row));
  const maxCol = Math.max(...nodes.map((n) => n.col));

  // Layout geometry (px)
  const CARD_W = 168;
  const CARD_H = 62;
  const GAP_X = 44;
  const GAP_Y = 48;
  const PAD_X = 24;
  const PAD_Y = 20;

  const getPos = (n) => ({
    x: PAD_X + n.col * (CARD_W + GAP_X),
    y: PAD_Y + n.row * (CARD_H + GAP_Y),
  });

  const totalW = PAD_X * 2 + (maxCol + 1) * CARD_W + maxCol * GAP_X;
  const totalH = PAD_Y * 2 + (maxRow + 1) * CARD_H + maxRow * GAP_Y;

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-stone-50 border border-stone-200 space-y-4">
      <div className="text-center">
        <span className="inline-block px-3 py-1 rounded-full bg-teal-100 text-teal-900 font-bold text-sm">
          {label}
        </span>
        <p className="text-[11px] text-stone-500 mt-1">
          Top = Oldest Generation · Bottom = Youngest Generation · Click any card to focus
        </p>
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="relative mx-auto" style={{ width: totalW, height: totalH }}>
          {/* Generation row guide lines */}
          {Array.from({ length: maxRow + 1 }).map((_, r) => (
            <div
              key={r}
              style={{ top: PAD_Y + r * (CARD_H + GAP_Y) + CARD_H / 2 }}
              className="absolute left-0 right-0 border-t border-dashed border-stone-200 pointer-events-none"
            />
          ))}

          {/* SVG Connectors */}
          <svg
            width={totalW}
            height={totalH}
            className="absolute inset-0 pointer-events-none"
          >
            {nodes.slice(1).map((curr, i) => {
              const prev = nodes[i];
              const p1 = getPos(prev);
              const p2 = getPos(curr);
              const x1 = p1.x + CARD_W / 2;
              const y1 = p1.y + CARD_H / 2;
              const x2 = p2.x + CARD_W / 2;
              const y2 = p2.y + CARD_H / 2;

              if (curr.rel === 'spouse') {
                return (
                  <g key={curr.idx}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fb7185" strokeWidth="2.5" strokeDasharray="4 3" />
                    <circle cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} r="9" fill="#fff1f2" stroke="#fb7185" strokeWidth="1.5" />
                    <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 + 3.5} textAnchor="middle" fontSize="10" fill="#e11d48">♥</text>
                  </g>
                );
              }

              // Orthogonal elbow connector between generations
              const midY = (y1 + y2) / 2;
              return (
                <path
                  key={curr.idx}
                  d={`M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`}
                  fill="none"
                  stroke="#0d9488"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}
          </svg>

          {/* Person Cards */}
          {nodes.map((n) => {
            const person = pMap[n.id];
            if (!person) return null;
            const { x, y } = getPos(n);
            const isStart = n.idx === 0;
            const isEnd = n.idx === nodes.length - 1;
            const isPeak = n.row === 0 && !isStart && !isEnd;

            const badge = isStart
              ? 'Person A'
              : isEnd
              ? 'Person B'
              : isPeak
              ? 'Common Ancestor'
              : `Gen ${n.row + 1}`;

            return (
              <button
                key={n.idx}
                type="button"
                onClick={() => onSelect(person.id)}
                style={{ left: x, top: y, width: CARD_W, height: CARD_H }}
                className={`absolute text-left px-3 py-2 rounded-xl border transition shadow-sm hover:shadow-md flex flex-col justify-center ${
                  isStart || isEnd
                    ? 'bg-teal-600 border-teal-700 text-white'
                    : isPeak
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-white border-stone-200 text-stone-800 hover:border-teal-400'
                }`}
              >
                <div className="font-semibold text-xs truncate">{fullName(person)}</div>
                <div className={`text-[10px] mt-0.5 truncate ${isStart || isEnd ? 'text-teal-100' : 'text-stone-500'}`}>
                  {badge}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// --- Holistic Top-Down Big Picture View ---
function BigPictureView({ persons, unions, role, getSpouse, getChildren, onFocus, onEdit }) {
  const [filterText, setFilterText] = useState('');
  const [showIssuesOnly, setShowIssuesOnly] = useState(false);
  const [selectedRootId, setSelectedRootId] = useState('');
  const [expandAll, setExpandAll] = useState(false);

  const { roots, issues } = useMemo(() => {
    const countSubtree = (pid, seen = new Set()) => {
      if (seen.has(pid)) return 0;
      seen.add(pid);
      let total = 1;
      for (const k of getChildren(pid)) total += countSubtree(k.id, seen);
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
      if (isRoot && (!sp || p.id < sp.id)) {
        rootCandidates.push({ person: p, spouse: sp, size: countSubtree(p.id) });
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
        <div className={`flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg hover:bg-stone-100 text-sm ${q && selfMatch ? 'bg-amber-50' : ''}`}>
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
            {sp && <span className="text-stone-500 truncate">&amp; <span className="text-stone-700">{fullName(sp)}</span></span>}
            {kids.length > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded bg-stone-200/70 text-stone-600 shrink-0">{kids.length}</span>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => onFocus(person.id)} className="text-xs px-2 py-1 rounded bg-teal-50 text-teal-700 hover:bg-teal-100">Focus</button>
            <button onClick={() => onEdit(person)} className="text-xs px-2 py-1 rounded border border-stone-200 hover:bg-white">
              {role === 'admin' ? 'Edit' : 'Suggest'}
            </button>
          </div>
        </div>
        {open && kids.length > 0 && (
          <div>{kids.map((k) => <TreeBranchNode key={k.id} person={k} depth={depth + 1} visited={nextVisited} />)}</div>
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
          <input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="Filter in tree..." className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm" />
        </div>
        <div className="flex items-end gap-2 pt-4">
          <button onClick={() => setExpandAll((e) => !e)} className="px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-50">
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
                <button onClick={() => onEdit(person)} className="text-xs px-2.5 py-1 rounded border border-stone-200">
                  {role === 'admin' ? 'Edit' : 'Suggest'}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl p-4 border border-stone-200 overflow-x-auto">
          {activeRoot ? <TreeBranchNode person={activeRoot.person} /> : <p className="text-sm text-stone-500">No root branches found.</p>}
        </div>
      )}
    </div>
  );
}

// --- Add / Edit / Suggest Modal ---
function MemberModal({ modal, role, persons, personOptions, unionOptions, editorName, setEditorName, onClose, onSave }) {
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
          <div>
            <h3 className="font-bold text-lg">
              {modal.title || (modal.mode === 'edit' ? 'Edit Member' : 'Add Family Member')}
            </h3>
            {role === 'viewer' && (
              <p className="text-xs text-amber-700 mt-0.5">
                Will appear in your preview immediately and go public once an Admin approves.
              </p>
            )}
          </div>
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
          {!modal.addParentForId && (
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
          )}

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
            <label className="block text-xs font-semibold text-stone-500 mb-1">
              Your Name {role === 'viewer' ? '(so Admin knows who suggested this)' : '(for Edit History)'}
            </label>
            <input placeholder="e.g. Tejas" value={editorName} onChange={(e) => setEditorName(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
          </div>
        </div>

        <button
          disabled={!form.firstName?.trim()}
          onClick={() => onSave(form)}
          className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" /> {role === 'admin' ? 'Save Member' : 'Submit Suggestion'}
        </button>
      </div>
    </div>
  );
}
