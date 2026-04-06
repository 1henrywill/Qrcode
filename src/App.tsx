import React, { useState, useEffect, useRef } from 'react';
import { 
  LayoutDashboard, 
  QrCode, 
  Palette, 
  Settings, 
  Search, 
  Bell, 
  Menu, 
  History,
  Download,
  Link,
  Check,
  Copy,
  RotateCcw,
  Zap,
  ChevronRight,
  Maximize2,
  LogOut,
  LogIn,
  Trash2,
  ExternalLink,
  AlertCircle
} from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  deleteDoc, 
  doc, 
  setDoc,
  serverTimestamp,
  Timestamp,
  getDocFromServer
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { logEvent } from 'firebase/analytics';
import { db, auth, storage, analytics, signInWithGoogle, logout, fetchConfig, getConfigString } from './firebase';
import { motion, AnimatePresence } from 'motion/react';

/** * DESIGN TOKENS 
 */
const COLORS = {
  accent: '#FF0080', 
  black: '#000000',
  zinc: {
    950: '#09090b',
    900: '#18181b',
    800: '#27272a',
    400: '#a1a1aa',
    100: '#f4f4f5'
  }
};

const NAVIGATION_ITEMS = [
  { id: 'editor', label: 'Editor Pro', icon: QrCode },
  { id: 'dashboard', label: 'Meus Códigos', icon: LayoutDashboard },
  { id: 'themes', label: 'Modelos', icon: Palette },
  { id: 'history', label: 'Recentes', icon: History },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

/**
 * ERROR HANDLING
 */
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * COMPONENTES DE INTERFACE
 */

const SectionTitle = ({ title, subtitle }: { title: string; subtitle?: string }) => (
  <div className="mb-6">
    <h3 className="text-lg font-bold text-zinc-900 tracking-tight">{title}</h3>
    {subtitle && <p className="text-sm text-zinc-400 font-medium">{subtitle}</p>}
  </div>
);

const StyleButton = ({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) => (
  <button
    onClick={onClick}
    className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-2xl border-2 transition-all gap-2 flex-1 ${
      active 
        ? 'border-[#FF0080] bg-[#FF0080]/5 text-[#FF0080]' 
        : 'border-zinc-100 bg-white text-zinc-400 hover:border-zinc-200'
    }`}
  >
    <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-lg border-2 flex items-center justify-center ${active ? 'border-[#FF0080]' : 'border-zinc-200'}`}>
      {children}
    </div>
    <span className="text-[9px] font-black uppercase tracking-tighter">{label}</span>
  </button>
);

interface SavedQRCode {
  id: string;
  uid: string;
  content: string;
  fgColor: string;
  bgColor: string;
  dotStyle: 'square' | 'rounded' | 'dots';
  createdAt: Timestamp;
  name?: string;
}

const THEMES = [
  { id: 'cyberpunk', name: 'Cyberpunk', fg: '#FF0080', bg: '#09090b', style: 'dots' },
  { id: 'minimal', name: 'Minimalist', fg: '#000000', bg: '#FFFFFF', style: 'square' },
  { id: 'forest', name: 'Nature', fg: '#059669', bg: '#F0FDF4', style: 'rounded' },
  { id: 'ocean', name: 'Deep Sea', fg: '#0284C7', bg: '#F0F9FF', style: 'rounded' },
  { id: 'sunset', name: 'Sunset', fg: '#F59E0B', bg: '#FFFBEB', style: 'dots' },
  { id: 'midnight', name: 'Midnight', fg: '#6366F1', bg: '#0F172A', style: 'square' },
];

const PALETTES = [
  { name: 'Vibe Pink', fg: '#FF0080', bg: '#FFFFFF' },
  { name: 'Dark Mode', fg: '#FFFFFF', bg: '#09090b' },
  { name: 'Gold Premium', fg: '#D4AF37', bg: '#1A1A1A' },
  { name: 'Soft Blue', fg: '#3B82F6', bg: '#F8FAFC' },
  { name: 'Toxic Green', fg: '#22C55E', bg: '#052E16' },
  { name: 'Royal Purple', fg: '#8B5CF6', bg: '#F5F3FF' },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState('editor');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [editorTab, setEditorTab] = useState('content');
  
  const [qrContent, setQrContent] = useState('https://vibecoding.com');
  const [contentType, setContentType] = useState<'url' | 'image' | 'text' | 'wifi'>('url');
  const [wifiConfig, setWifiConfig] = useState({ ssid: '', password: '', encryption: 'WPA' });
  const [logoUrl, setLogoUrl] = useState('');
  const [fgColor, setFgColor] = useState('#000000');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [dotStyle, setDotStyle] = useState<'square' | 'rounded' | 'dots'>('square');
  const [copied, setCopied] = useState(false);
  const [savedCodes, setSavedCodes] = useState<SavedQRCode[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [promoMessage, setPromoMessage] = useState('');
  const [showPromo, setShowPromo] = useState(false);

  useEffect(() => {
    const initRemoteConfig = async () => {
      await fetchConfig();
      setPromoMessage(getConfigString('welcome_message'));
      setShowPromo(getConfigString('show_promo_banner') === 'true');
    };
    initRemoteConfig();
    
    if (analytics) {
      logEvent(analytics, 'page_view', { page_title: 'Home' });
    }
  }, []);

  useEffect(() => {
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if(error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();
  }, []);

  useEffect(() => {
    if (contentType === 'wifi') {
      const wifiStr = `WIFI:S:${wifiConfig.ssid};T:${wifiConfig.encryption};P:${wifiConfig.password};;`;
      setQrContent(wifiStr);
    }
  }, [wifiConfig, contentType]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isAuthReady || !user) {
      setSavedCodes([]);
      return;
    }

    const q = query(
      collection(db, 'qrcodes'),
      where('uid', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const codes = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as SavedQRCode[];
      setSavedCodes(codes);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'qrcodes');
    });

    return () => unsubscribe();
  }, [isAuthReady, user]);

  const handleCopy = () => {
    navigator.clipboard.writeText(qrContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async () => {
    if (!user) {
      alert("Por favor, faça login para salvar seus códigos.");
      return;
    }

    setIsSaving(true);
    try {
      await addDoc(collection(db, 'qrcodes'), {
        uid: user.uid,
        content: qrContent,
        fgColor,
        bgColor,
        dotStyle,
        logoUrl,
        createdAt: serverTimestamp(),
        name: `QR Code ${contentType.toUpperCase()} ${new Date().toLocaleDateString()}`
      });
      if (analytics) logEvent(analytics, 'save_qr_code', { content_type: contentType });
      setActiveTab('dashboard');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'qrcodes');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'qrcodes', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `qrcodes/${id}`);
    }
  };

  const downloadQR = () => {
    const canvas = document.getElementById('qr-canvas-download') as HTMLCanvasElement;
    if (canvas) {
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `qrvibe-${Date.now()}.png`;
      link.href = url;
      link.click();
    }
  };

  const loadSavedCode = (code: SavedQRCode) => {
    setQrContent(code.content);
    setFgColor(code.fgColor);
    setBgColor(code.bgColor);
    setDotStyle(code.dotStyle);
    setActiveTab('editor');
    setEditorTab('content');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    setIsUploading(true);
    try {
      const storageRef = ref(storage, `logos/${user.uid}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      setLogoUrl(url);
      if (analytics) logEvent(analytics, 'upload_logo', { file_type: file.type });
    } catch (error) {
      console.error("Error uploading logo:", error);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="flex h-screen w-full bg-[#FBFBFC] text-zinc-950 overflow-hidden font-sans">
      
      {/* MOBILE OVERLAY */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] md:hidden" 
            onClick={() => setIsSidebarOpen(false)} 
          />
        )}
      </AnimatePresence>

      {/* SIDEBAR */}
      <aside className={`
        fixed md:relative z-[70] h-full bg-[#09090b] text-white transition-all duration-300 flex-shrink-0
        ${isSidebarOpen ? 'w-64 translate-x-0' : 'w-64 -translate-x-full md:translate-x-0'}
      `}>
        <div className="flex flex-col h-full overflow-hidden">
          {/* Logo Section */}
          <div className="p-8 pb-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[#FF0080] rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(255,0,128,0.3)]">
                <QrCode size={22} className="text-white" />
              </div>
              <span className="text-xl font-black tracking-tighter uppercase italic">
                QR<span className="text-[#FF0080]">Vibe</span>
              </span>
            </div>
          </div>

          {/* Nav Items */}
          <nav className="flex-1 px-4 space-y-1 overflow-y-auto">
            {NAVIGATION_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl transition-all group ${
                  activeTab === item.id 
                    ? 'bg-[#FF0080] text-white font-bold shadow-lg shadow-[#FF0080]/20' 
                    : 'text-zinc-500 hover:text-white hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-3">
                  <item.icon size={19} />
                  <span className="text-sm">{item.label}</span>
                </div>
                {activeTab === item.id && <ChevronRight size={14} />}
              </button>
            ))}
          </nav>

          {/* User Section */}
          <div className="p-4 mt-auto border-t border-zinc-800/50">
            {user ? (
              <div className="flex items-center gap-3 p-2 bg-zinc-900/50 rounded-2xl border border-zinc-800">
                <img src={user.photoURL || ''} alt={user.displayName || ''} className="w-10 h-10 rounded-full border border-[#FF0080]" referrerPolicy="no-referrer" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold truncate">{user.displayName}</p>
                  <button onClick={logout} className="text-[10px] text-zinc-500 hover:text-[#FF0080] flex items-center gap-1 transition-colors">
                    <LogOut size={10} /> Sair
                  </button>
                </div>
              </div>
            ) : (
              <button 
                onClick={signInWithGoogle}
                className="w-full flex items-center justify-center gap-2 py-3 bg-white text-black rounded-xl text-xs font-black hover:bg-[#FF0080] hover:text-white transition-all active:scale-95"
              >
                <LogIn size={16} /> Entrar com Google
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* MAIN VIEWPORT */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        
        {/* HEADER */}
        <header className="h-20 bg-white/80 backdrop-blur-md border-b border-zinc-100 px-6 sm:px-10 flex items-center justify-between flex-shrink-0 z-40">
          <div className="flex items-center gap-4">
            <button onClick={() => setIsSidebarOpen(true)} className="md:hidden p-2 hover:bg-zinc-100 rounded-lg">
              <Menu size={24} />
            </button>
            <div className="hidden lg:flex items-center gap-2 text-sm font-bold text-zinc-400">
               <span className="hover:text-black cursor-pointer" onClick={() => setActiveTab('editor')}>Editor</span>
               <ChevronRight size={14} />
               <span className="text-black">{activeTab === 'editor' ? 'Gerador de Estilo' : 'Dashboard'}</span>
            </div>
            {showPromo && (
              <div className="hidden xl:flex items-center gap-2 px-4 py-1.5 bg-[#FF0080]/10 text-[#FF0080] rounded-full text-[10px] font-black uppercase tracking-widest border border-[#FF0080]/20 animate-pulse">
                <Zap size={12} /> {promoMessage}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-6">
            <button className="p-2.5 text-zinc-400 hover:text-black transition-colors relative">
              <Bell size={20} />
              <span className="absolute top-2.5 right-2.5 w-2 h-2 bg-[#FF0080] rounded-full border-2 border-white"></span>
            </button>
            <div className="h-6 w-px bg-zinc-200 hidden sm:block"></div>
            <div className="flex items-center gap-3 pl-2">
              {user ? (
                <img src={user.photoURL || ''} alt="User" className="w-9 h-9 rounded-full border-2 border-[#FF0080]" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-9 h-9 rounded-full bg-zinc-950 border-2 border-zinc-800 flex items-center justify-center text-[10px] font-black text-white shadow-inner">
                  ?
                </div>
              )}
            </div>
          </div>
        </header>

        {/* CONTENT AREA */}
        <main className="flex-1 overflow-y-auto bg-[#FBFBFC]">
          <div className="max-w-[1400px] mx-auto p-6 sm:p-10">
            
            {activeTab === 'editor' && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-12"
              >
                {/* Top Toolbar */}
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                  <div>
                    <h1 className="text-4xl sm:text-5xl font-black text-zinc-950 tracking-tighter mb-3 leading-none">Personalizar QR</h1>
                    <p className="text-zinc-400 text-sm font-medium">Estilize seu QR Code com a identidade da sua marca.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                     <button 
                      onClick={() => {
                        setQrContent('https://vibecoding.com');
                        setContentType('url');
                        setFgColor('#000000');
                        setBgColor('#FFFFFF');
                        setDotStyle('square');
                        setLogoUrl('');
                      }}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-3 bg-white border border-zinc-200 rounded-xl text-sm font-bold hover:border-zinc-300 transition-all active:scale-95 shadow-sm"
                     >
                        <RotateCcw size={18} /> Resetar
                     </button>
                     <button 
                      onClick={downloadQR}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-8 py-3 bg-black text-white rounded-xl text-sm font-black hover:bg-zinc-800 transition-all shadow-xl shadow-black/10 active:scale-95 whitespace-nowrap"
                     >
                        <Download size={18} /> Baixar QR
                     </button>
                  </div>
                </div>

                {/* MAIN GRID */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
                  
                  {/* LEFT: SETTINGS */}
                  <div className="xl:col-span-7 space-y-6">
                    <div className="flex bg-zinc-100/50 p-1 rounded-2xl border border-zinc-100 gap-1 overflow-x-auto no-scrollbar">
                       {[
                         { id: 'content', label: 'Conteúdo', icon: Link },
                         { id: 'colors', label: 'Cores', icon: Palette },
                         { id: 'design', label: 'Estilo', icon: Maximize2 }
                       ].map(tab => (
                         <button
                          key={tab.id}
                          onClick={() => setEditorTab(tab.id)}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold transition-all min-w-[100px] ${
                            editorTab === tab.id 
                              ? 'bg-white text-black shadow-md' 
                              : 'text-zinc-400 hover:text-zinc-600'
                          }`}
                         >
                           <tab.icon size={16} /> {tab.label}
                         </button>
                       ))}
                    </div>

                    <div className="bg-white rounded-[32px] border border-zinc-100 shadow-sm p-6 sm:p-10 min-h-[420px]">
                      {editorTab === 'content' && (
                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <SectionTitle title="Informações do Código" subtitle="Escolha o tipo de conteúdo e insira o link." />
                          
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-8">
                             {[
                               { id: 'url', label: 'URL / Link', icon: Link },
                               { id: 'image', label: 'Imagem', icon: Palette },
                               { id: 'text', label: 'Texto', icon: ChevronRight },
                               { id: 'wifi', label: 'Wi-Fi', icon: Zap }
                             ].map(t => (
                               <button 
                                key={t.id} 
                                onClick={() => setContentType(t.id as any)}
                                className={`px-4 py-3 border rounded-xl text-[10px] font-black transition-all uppercase tracking-widest flex flex-col items-center gap-2 ${
                                  contentType === t.id 
                                    ? 'bg-black text-white border-black shadow-lg' 
                                    : 'bg-zinc-50 text-zinc-500 border-zinc-100 hover:bg-zinc-100'
                                }`}
                               >
                                 <t.icon size={16} />
                                 {t.label}
                               </button>
                             ))}
                          </div>

                          <div className="space-y-6">
                            {contentType !== 'wifi' ? (
                              <div className="relative group">
                                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 group-focus-within:text-[#FF0080] transition-colors">
                                  {contentType === 'url' ? <Link size={20} /> : contentType === 'image' ? <Palette size={20} /> : <ChevronRight size={20} />}
                                </div>
                                <input 
                                  type="text" 
                                  value={qrContent}
                                  onChange={(e) => setQrContent(e.target.value)}
                                  placeholder={contentType === 'url' ? "https://exemplo.com" : contentType === 'image' ? "Link da Imagem (URL)" : "Digite seu texto aqui"}
                                  className="w-full pl-12 pr-4 py-4 bg-zinc-50 border-2 border-transparent focus:border-[#FF0080] focus:bg-white rounded-2xl outline-none transition-all font-bold text-zinc-700"
                                />
                                {contentType === 'image' && (
                                  <p className="mt-2 text-[10px] text-zinc-400 font-medium">Dica: Cole o link direto da imagem (ex: .jpg, .png).</p>
                                )}
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest">Nome da Rede (SSID)</label>
                                  <input 
                                    type="text" 
                                    value={wifiConfig.ssid}
                                    onChange={(e) => setWifiConfig({...wifiConfig, ssid: e.target.value})}
                                    className="w-full px-4 py-3 bg-zinc-50 border-2 border-transparent focus:border-[#FF0080] rounded-xl outline-none font-bold text-zinc-700"
                                  />
                                </div>
                                <div className="space-y-2">
                                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest">Senha</label>
                                  <input 
                                    type="password" 
                                    value={wifiConfig.password}
                                    onChange={(e) => setWifiConfig({...wifiConfig, password: e.target.value})}
                                    className="w-full px-4 py-3 bg-zinc-50 border-2 border-transparent focus:border-[#FF0080] rounded-xl outline-none font-bold text-zinc-700"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {editorTab === 'colors' && (
                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <SectionTitle title="Esquema de Cores" subtitle="Contraste é a chave para o escaneamento." />
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            <div className="p-6 bg-zinc-50 rounded-3xl border border-zinc-100">
                              <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest mb-4 block">Frente (Dados)</label>
                              <div className="flex items-center gap-4">
                                 <input type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} className="w-14 h-14 rounded-xl cursor-pointer bg-transparent border-none p-0 overflow-hidden" />
                                 <span className="font-mono text-lg font-black">{fgColor}</span>
                              </div>
                            </div>
                            <div className="p-6 bg-zinc-50 rounded-3xl border border-zinc-100">
                              <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest mb-4 block">Fundo</label>
                              <div className="flex items-center gap-4">
                                 <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-14 h-14 rounded-xl cursor-pointer bg-transparent border-none p-0 overflow-hidden" />
                                 <span className="font-mono text-lg font-black">{bgColor}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {editorTab === 'design' && (
                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-10">
                          <div>
                            <SectionTitle title="Formatos e Estilos" subtitle="Personalize o visual dos módulos de dados." />
                            <div className="flex flex-wrap sm:flex-nowrap gap-4">
                              <StyleButton label="Square" active={dotStyle === 'square'} onClick={() => setDotStyle('square')}>
                                 <div className="w-6 h-6 bg-current" />
                              </StyleButton>
                              <StyleButton label="Rounded" active={dotStyle === 'rounded'} onClick={() => setDotStyle('rounded')}>
                                 <div className="w-6 h-6 bg-current rounded-full" />
                              </StyleButton>
                              <StyleButton label="Premium" active={dotStyle === 'dots'} onClick={() => setDotStyle('dots')}>
                                 <div className="grid grid-cols-2 gap-1">
                                    <div className="w-2.5 h-2.5 bg-current rounded-full" />
                                    <div className="w-2.5 h-2.5 bg-current rounded-full" />
                                 </div>
                              </StyleButton>
                            </div>
                          </div>

                          <div>
                            <SectionTitle title="Logotipo Central" subtitle="Adicione sua marca ao centro do QR Code." />
                            <div className="space-y-4">
                              <div className="relative group">
                                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 group-focus-within:text-[#FF0080] transition-colors"><Palette size={20} /></div>
                                <input 
                                  type="text" 
                                  value={logoUrl}
                                  onChange={(e) => setLogoUrl(e.target.value)}
                                  placeholder="URL do Logotipo (ex: .png transparente)"
                                  className="w-full pl-12 pr-4 py-4 bg-zinc-50 border-2 border-transparent focus:border-[#FF0080] focus:bg-white rounded-2xl outline-none transition-all font-bold text-zinc-700"
                                />
                              </div>
                              <div className="flex items-center gap-4">
                                <div className="flex-1 h-px bg-zinc-100"></div>
                                <span className="text-[10px] font-black text-zinc-300 uppercase tracking-widest">OU</span>
                                <div className="flex-1 h-px bg-zinc-100"></div>
                              </div>
                              <label className="flex items-center justify-center gap-3 w-full p-4 bg-zinc-50 border-2 border-dashed border-zinc-200 rounded-2xl cursor-pointer hover:border-[#FF0080] hover:bg-white transition-all group">
                                {isUploading ? (
                                  <RotateCcw className="animate-spin text-[#FF0080]" size={20} />
                                ) : (
                                  <Download size={20} className="text-zinc-400 group-hover:text-[#FF0080]" />
                                )}
                                <span className="text-xs font-bold text-zinc-500 group-hover:text-black">
                                  {isUploading ? 'Enviando...' : 'Fazer Upload do Logo'}
                                </span>
                                <input type="file" className="hidden" accept="image/*" onChange={handleLogoUpload} disabled={isUploading || !user} />
                              </label>
                              {!user && <p className="text-[10px] text-red-400 font-bold text-center">Faça login para fazer upload de arquivos.</p>}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* RIGHT: LIVE PREVIEW */}
                  <div className="xl:col-span-5 w-full">
                    <div className="bg-zinc-950 rounded-[40px] p-8 sm:p-12 shadow-2xl relative overflow-hidden group border border-zinc-900">
                      <div className="absolute -top-20 -right-20 w-80 h-80 bg-[#FF0080] rounded-full blur-[140px] opacity-20 group-hover:opacity-40 transition-all duration-1000"></div>

                      <div className="relative z-10">
                        <div className="flex justify-center mb-10">
                           <span className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-black uppercase text-[#FF0080] tracking-widest backdrop-blur-sm">Live Preview</span>
                        </div>

                        <div 
                          className="aspect-square w-full max-w-[320px] mx-auto rounded-[32px] p-8 shadow-2xl transition-all duration-500 group-hover:rotate-1 flex items-center justify-center overflow-hidden bg-white"
                          style={{ backgroundColor: bgColor }}
                        >
                          {/* Hidden Canvas for High-Quality Download */}
                          <div className="hidden">
                            <QRCodeCanvas
                              id="qr-canvas-download"
                              value={qrContent || 'https://vibecoding.com'}
                              size={1024}
                              bgColor={bgColor}
                              fgColor={fgColor}
                              level="H"
                              includeMargin={true}
                              imageSettings={logoUrl ? {
                                src: logoUrl,
                                height: 240,
                                width: 240,
                                excavate: true,
                              } : undefined}
                            />
                          </div>

                          {/* Visible SVG for Sharp Preview */}
                          <QRCodeSVG
                            value={qrContent || 'https://vibecoding.com'}
                            size={256}
                            bgColor={bgColor}
                            fgColor={fgColor}
                            level="H"
                            includeMargin={false}
                            imageSettings={logoUrl ? {
                              src: logoUrl,
                              height: 60,
                              width: 60,
                              excavate: true,
                            } : undefined}
                            className="w-full h-full"
                            style={{ 
                              borderRadius: dotStyle === 'rounded' ? '1.5rem' : '0'
                            }}
                          />
                        </div>

                        <div className="mt-12 text-center space-y-6">
                           <p className="text-white/40 text-xs font-bold truncate max-w-[240px] mx-auto opacity-50 px-4">
                             {qrContent || 'Configurando destino...'}
                           </p>
                           <div className="flex flex-col sm:flex-row gap-3">
                              <button 
                                onClick={handleCopy}
                                className="flex items-center justify-center gap-2 p-4 bg-white/5 hover:bg-white/10 text-white rounded-2xl transition-all active:scale-95 border border-white/5"
                              >
                                {copied ? <Check size={20} className="text-[#FF0080]" /> : <Copy size={20} />}
                                <span className="text-xs font-bold sm:hidden">Copiar Link</span>
                              </button>
                              <button 
                                onClick={handleSave}
                                disabled={isSaving}
                                className="flex-1 flex items-center justify-center gap-3 px-6 py-4 bg-[#FF0080] text-white font-black rounded-2xl text-sm transition-all shadow-xl shadow-[#FF0080]/30 hover:scale-[1.02] active:scale-95 disabled:opacity-50"
                              >
                                {isSaving ? <RotateCcw className="animate-spin" size={20} /> : <History size={20} />}
                                Salvar no Histórico
                              </button>
                           </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 bg-white border border-zinc-100 rounded-3xl p-5 flex items-center gap-4 shadow-sm">
                       <div className="w-12 h-12 bg-emerald-50 text-emerald-500 rounded-2xl flex items-center justify-center">
                          <Check size={24} strokeWidth={3} />
                       </div>
                       <div>
                          <h4 className="font-extrabold text-sm text-zinc-900">Leitura Verificada</h4>
                          <p className="text-[11px] text-zinc-400 font-bold uppercase tracking-tighter">O contraste está excelente!</p>
                       </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'dashboard' && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-4xl font-black text-zinc-950 tracking-tighter mb-2">Meus Códigos</h1>
                    <p className="text-zinc-400 text-sm font-medium">Você possui {savedCodes.length} códigos salvos.</p>
                  </div>
                  <button 
                    onClick={() => setActiveTab('editor')}
                    className="flex items-center gap-2 px-6 py-3 bg-black text-white rounded-xl text-sm font-black hover:bg-zinc-800 transition-all"
                  >
                    <QrCode size={18} /> Novo QR
                  </button>
                </div>

                {!user ? (
                  <div className="bg-white border-2 border-dashed border-zinc-200 rounded-[32px] p-20 text-center">
                    <div className="w-20 h-20 bg-zinc-50 rounded-full flex items-center justify-center mx-auto mb-6">
                      <LogIn size={32} className="text-zinc-300" />
                    </div>
                    <h3 className="text-xl font-black mb-2">Acesse sua conta</h3>
                    <p className="text-zinc-400 text-sm mb-8 max-w-xs mx-auto">Faça login para salvar e gerenciar seus QR Codes personalizados.</p>
                    <button 
                      onClick={signInWithGoogle}
                      className="px-8 py-4 bg-[#FF0080] text-white font-black rounded-2xl shadow-xl shadow-[#FF0080]/20 hover:scale-105 transition-all"
                    >
                      Entrar com Google
                    </button>
                  </div>
                ) : savedCodes.length === 0 ? (
                  <div className="bg-white border-2 border-dashed border-zinc-200 rounded-[32px] p-20 text-center">
                    <div className="w-20 h-20 bg-zinc-50 rounded-full flex items-center justify-center mx-auto mb-6">
                      <QrCode size={32} className="text-zinc-300" />
                    </div>
                    <h3 className="text-xl font-black mb-2">Nenhum código ainda</h3>
                    <p className="text-zinc-400 text-sm mb-8 max-w-xs mx-auto">Crie seu primeiro QR Code personalizado e salve-o aqui.</p>
                    <button 
                      onClick={() => setActiveTab('editor')}
                      className="px-8 py-4 bg-black text-white font-black rounded-2xl shadow-xl shadow-black/10 hover:scale-105 transition-all"
                    >
                      Criar Agora
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {savedCodes.map((code) => (
                      <motion.div 
                        key={code.id}
                        layout
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="bg-white border border-zinc-100 rounded-3xl p-6 shadow-sm hover:shadow-xl transition-all group"
                      >
                        <div className="flex items-start justify-between mb-6">
                          <div 
                            className="w-24 h-24 rounded-2xl p-2 flex items-center justify-center cursor-pointer"
                            style={{ backgroundColor: code.bgColor }}
                            onClick={() => loadSavedCode(code)}
                          >
                            <QRCodeCanvas
                              value={code.content}
                              size={80}
                              bgColor={code.bgColor}
                              fgColor={code.fgColor}
                              level="M"
                            />
                          </div>
                          <div className="flex gap-1">
                             <button 
                              onClick={() => handleDelete(code.id)}
                              className="p-2 text-zinc-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                             >
                               <Trash2 size={18} />
                             </button>
                             <button 
                              onClick={() => loadSavedCode(code)}
                              className="p-2 text-zinc-300 hover:text-black hover:bg-zinc-50 rounded-lg transition-all"
                             >
                               <Maximize2 size={18} />
                             </button>
                          </div>
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-zinc-900 truncate mb-1">{code.name || 'Sem nome'}</h4>
                          <p className="text-xs text-zinc-400 font-medium truncate mb-4">{code.content}</p>
                          <div className="flex items-center justify-between pt-4 border-t border-zinc-50">
                            <span className="text-[10px] font-black text-zinc-300 uppercase tracking-widest">
                              {code.createdAt?.toDate().toLocaleDateString()}
                            </span>
                            <a 
                              href={code.content} 
                              target="_blank" 
                              rel="noreferrer"
                              className="text-[#FF0080] hover:underline text-[10px] font-black uppercase tracking-widest flex items-center gap-1"
                            >
                              Visitar <ExternalLink size={10} />
                            </a>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'themes' && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-12"
              >
                <div>
                  <h1 className="text-4xl font-black text-zinc-950 tracking-tighter mb-2">Modelos & Paletas</h1>
                  <p className="text-zinc-400 text-sm font-medium">Escolha um estilo pronto para acelerar sua criação.</p>
                </div>

                <div className="space-y-10">
                  {/* Themes Section */}
                  <section>
                    <SectionTitle title="Modelos Completos" subtitle="Combinações de cores e formatos de módulos." />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {THEMES.map((theme) => (
                        <button
                          key={theme.id}
                          onClick={() => {
                            setFgColor(theme.fg);
                            setBgColor(theme.bg);
                            setDotStyle(theme.style as any);
                            setActiveTab('editor');
                          }}
                          className="group relative bg-white border border-zinc-100 rounded-[32px] p-6 text-left hover:shadow-2xl transition-all hover:-translate-y-1 overflow-hidden"
                        >
                          <div className="flex items-center gap-4 mb-6">
                            <div 
                              className="w-16 h-16 rounded-2xl flex items-center justify-center shadow-inner"
                              style={{ backgroundColor: theme.bg }}
                            >
                              <QRCodeCanvas
                                value="preview"
                                size={40}
                                bgColor={theme.bg}
                                fgColor={theme.fg}
                                level="L"
                              />
                            </div>
                            <div>
                              <h4 className="font-black text-zinc-900">{theme.name}</h4>
                              <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest">{theme.style}</p>
                            </div>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex -space-x-2">
                              <div className="w-6 h-6 rounded-full border-2 border-white" style={{ backgroundColor: theme.fg }} />
                              <div className="w-6 h-6 rounded-full border-2 border-white" style={{ backgroundColor: theme.bg }} />
                            </div>
                            <span className="text-[10px] font-black text-[#FF0080] opacity-0 group-hover:opacity-100 transition-opacity">APLICAR MODELO</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Palettes Section */}
                  <section>
                    <SectionTitle title="Paletas de Cores" subtitle="Apenas o esquema cromático para seu design." />
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {PALETTES.map((palette) => (
                        <button
                          key={palette.name}
                          onClick={() => {
                            setFgColor(palette.fg);
                            setBgColor(palette.bg);
                            setActiveTab('editor');
                            setEditorTab('colors');
                          }}
                          className="bg-white border border-zinc-100 p-4 rounded-2xl flex items-center gap-3 hover:border-[#FF0080] transition-all group"
                        >
                          <div className="flex flex-col w-10 h-10 rounded-lg overflow-hidden border border-zinc-100">
                            <div className="flex-1" style={{ backgroundColor: palette.fg }} />
                            <div className="flex-1" style={{ backgroundColor: palette.bg }} />
                          </div>
                          <div className="flex-1 text-left">
                            <p className="text-xs font-black text-zinc-900 truncate">{palette.name}</p>
                            <p className="text-[9px] text-zinc-400 font-bold uppercase tracking-tighter">Aplicar Cores</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
              </motion.div>
            )}

            {(activeTab === 'history' || activeTab === 'settings') && (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                 <div className="w-20 h-20 bg-zinc-100 rounded-full flex items-center justify-center mb-6">
                    <AlertCircle size={32} className="text-zinc-400" />
                 </div>
                 <h2 className="text-2xl font-black mb-2">Em breve</h2>
                 <p className="text-zinc-400 max-w-xs">Estamos trabalhando nesta funcionalidade para a próxima atualização do QRVibe.</p>
              </div>
            )}

          </div>
        </main>
      </div>
    </div>
  );
}
