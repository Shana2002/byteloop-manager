import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import './styles.css'
import './panels.css'
import './responsive.css'
import { Auth, AuthPage } from './Auth'
import { demo, supabase } from './supabase'

const Workspace=lazy(()=>import('./App'))

function App(){
  if(demo) return <Workspace/>
  if(!supabase) return <AuthPage title="Workspace setup required">
    <p role="alert">Configure the Supabase project URL and publishable key, then restart ByteLoop.</p>
  </AuthPage>
  return <Auth client={supabase}>{id=><Workspace key={id} userId={id}/>}</Auth>
}

createRoot(document.getElementById('root')!).render(<StrictMode>
  <Suspense fallback={<AuthPage title="Opening ByteLoop"><p role="status">Loading your workspace…</p></AuthPage>}>
    <App/>
  </Suspense>
</StrictMode>)
