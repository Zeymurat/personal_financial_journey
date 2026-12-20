// src/contexts/AuthContext.tsx
import { createContext, useContext, useEffect, useState, useMemo, ReactNode } from 'react';
import {
  User as FirebaseUser,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  UserCredential,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  deleteUser,
} from 'firebase/auth';
// Firestore için gerekli metodlar: doc, setDoc, getDoc
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { authAPI } from '../services/apiService';
import {
  clearStoredAuthTokens,
  getStoredAccessToken,
  setStoredAccessToken,
} from '../services/authTokenStore';



// User tipi (types.ts olmadığı için buraya eklendi)
interface User {
  id: string;
  email: string;
  name: string;
  avatar: string;
  createdAt: string;
}

function safeAvatar(url?: string | null): string {
  if (!url || url.includes('ui-avatars.com')) return '';
  return url;
}

// AuthContext tipi
interface AuthContextType {
  currentUser: User | null | undefined;
  login: (email: string, password: string) => Promise<UserCredential>;
  signup: (email: string, password: string, name: string) => Promise<UserCredential>;
  logout: () => Promise<void>;
  signInWithGoogle: () => Promise<UserCredential>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  hasPasswordProvider: boolean;
  loading: boolean;
  authenticating: boolean; // Tracks if backend authentication is in progress
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [currentUser, setCurrentUser] = useState<User | null | undefined>(undefined);
  const [hasPasswordProvider, setHasPasswordProvider] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authenticating, setAuthenticating] = useState(false);

  /**
   * Firebase ID token'ı al, store'a yaz, gerekirse backend'e doğrulat.
   * getIdToken(false): süresi dolmamışsa cache (O(1)); dolmuşsa Firebase refresh.
   */
  const processUserAuthentication = async (user: FirebaseUser) => {
    try {
      const hadToken = Boolean(getStoredAccessToken());
      const idToken = await user.getIdToken(false);
      setStoredAccessToken(idToken);

      // İlk oturum / store boşsa backend verify; sonraki yüklemelerde apiRequest zaten taze token kullanır
      if (!hadToken) {
        return await authAPI.firebaseLogin(idToken);
      }
      return { access: idToken };
    } catch (error) {
      await authAPI.logout();
      throw error;
    }
  };

  // Firestore'da kullanıcı dokümanının varlığını kontrol eder ve yoksa oluşturur
  const ensureFirestoreUserDocument = async (firebaseUser: FirebaseUser, initialName?: string) => {
    const userDocRef = doc(db, 'users', firebaseUser.uid);
    const userDocSnap = await getDoc(userDocRef);

    if (!userDocSnap.exists()) {
      // Eğer Firestore'da kullanıcı dokümanı yoksa, oluştur
      const displayName = initialName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User';
      const avatarUrl = safeAvatar(firebaseUser.photoURL);

      await setDoc(userDocRef, {
        id: firebaseUser.uid,
        name: displayName,
        email: firebaseUser.email || '',
        avatar: avatarUrl,
        createdAt: new Date().toISOString(),
      });
    }
  };

  // Firebase Auth profilini ve yerel state'i aynı anda güncellemek için yardımcı fonksiyon
  const updateUserProfileAndState = async (firebaseUser: FirebaseUser, displayName?: string, photoURL?: string) => {
    const finalDisplayName = displayName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User';
    const finalPhotoURL = safeAvatar(photoURL || firebaseUser.photoURL);

    const currentPhoto = safeAvatar(firebaseUser.photoURL);
    if (firebaseUser.displayName !== finalDisplayName || currentPhoto !== finalPhotoURL) {
      await updateProfile(firebaseUser, {
        displayName: finalDisplayName,
        photoURL: finalPhotoURL || null
      });
    }

    const updatedUser: User = {
      id: firebaseUser.uid,
      email: firebaseUser.email || '',
      name: finalDisplayName,
      avatar: finalPhotoURL,
      createdAt: firebaseUser.metadata.creationTime || new Date().toISOString()
    };

    setCurrentUser(updatedUser);
    return updatedUser;
  };

  // Kullanıcı oturum durumunu takip et
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setHasPasswordProvider(
          firebaseUser.providerData.some((p) => p.providerId === EmailAuthProvider.PROVIDER_ID)
        );
        await updateUserProfileAndState(firebaseUser);
        // Oturum açan her kullanıcı için Firestore dokümanını kontrol et
        try {
          await ensureFirestoreUserDocument(firebaseUser);
        } catch (error) {
          // Firestore permission hatası olsa bile login'i engelleme
        }
        
        // Her auth state'te token'ı Firebase ile senkronize et (süresi dolmuşsa sessiz yenilenir)
        setAuthenticating(true);
        try {
          await processUserAuthentication(firebaseUser);
        } catch {
          // Token alınamazsa apiRequest / useTokenValidation oturumu kapatır
        } finally {
          setAuthenticating(false);
        }
      } else {
        setCurrentUser(null);
        setHasPasswordProvider(false);
        setAuthenticating(false);
        clearStoredAuthTokens();
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // E-posta ve şifre ile kayıt
  const signup = async (email: string, password: string, name: string) => {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;

    if (user) {
      await updateUserProfileAndState(user, name);
      // Kayıt işleminden sonra Firestore'a kaydı garanti et
      await ensureFirestoreUserDocument(user, name);
    }
    return userCredential;
  };

  // E-posta ve şifre ile giriş
  const login = async (email: string, password: string) => {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    // Giriş işleminden sonra Firestore'a kaydı garanti et
    // Not: processUserAuthentication onAuthStateChanged içinde çağrılıyor
    // Burada sadece Firestore dokümanını kontrol ediyoruz
    if (userCredential.user) {
      await ensureFirestoreUserDocument(userCredential.user);
    }
    return userCredential;
  };

  // Google ile giriş
  const signInWithGoogle = async () => {
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      // Google ile girişten sonra Firestore'a kaydı garanti et
      // Not: processUserAuthentication onAuthStateChanged içinde çağrılıyor
      // Burada sadece Firestore dokümanını kontrol ediyoruz
      if (result.user) {
        await ensureFirestoreUserDocument(result.user);
      }

      return result;
    } catch (error: any) {
      throw new Error(error.message);
    }
  };

  const logout = async (): Promise<void> => {
    await authAPI.logout();
    await signOut(auth);
  };

  const changePassword = async (currentPassword: string, newPassword: string): Promise<void> => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser?.email) {
      throw new Error('auth/no-email');
    }
    if (
      !firebaseUser.providerData.some((p) => p.providerId === EmailAuthProvider.PROVIDER_ID)
    ) {
      throw new Error('auth/no-password-provider');
    }
    const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
    await reauthenticateWithCredential(firebaseUser, credential);
    await updatePassword(firebaseUser, newPassword);
  };

  const deleteAccount = async (password?: string): Promise<void> => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      throw new Error('Oturum bulunamadı.');
    }
    const usesPassword = firebaseUser.providerData.some(
      (p) => p.providerId === EmailAuthProvider.PROVIDER_ID
    );
    if (usesPassword) {
      if (!firebaseUser.email || !password) {
        throw new Error('Hesabı silmek için şifrenizi girin.');
      }
      await reauthenticateWithCredential(
        firebaseUser,
        EmailAuthProvider.credential(firebaseUser.email, password)
      );
    } else {
      await reauthenticateWithPopup(firebaseUser, new GoogleAuthProvider());
    }

    await authAPI.deleteAccount();
    try {
      await deleteUser(firebaseUser);
    } catch (error: any) {
      if (error?.code !== 'auth/user-not-found') {
        throw error;
      }
    }
    clearStoredAuthTokens();
  };

  const value = useMemo(() => ({
    currentUser,
    login,
    signup,
    logout,
    signInWithGoogle,
    changePassword,
    deleteAccount,
    hasPasswordProvider,
    loading,
    authenticating
  }), [currentUser, hasPasswordProvider, loading, authenticating]);

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  // Explicitly return as AuthContextType to ensure type safety
  return context as AuthContextType;
}