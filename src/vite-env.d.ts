/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MEDIA_URL?: string;
  readonly VITE_FIREBASE_EMULATORS?: string;
  readonly VITE_EVENT_ID?: string;
  readonly VITE_TOURNAMENT_FORMAT?: string;
}
