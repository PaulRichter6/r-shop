import { createRoot } from 'react-dom/client'
import '@fontsource-variable/nunito'
import './styles.css'
import App from './App.tsx'

import { installAndroidApi, secondDisplayPage } from './platform/android.ts'
import { SecondDisplay } from './platform/SecondDisplay.tsx'

installAndroidApi()
createRoot(document.getElementById('root')!).render(secondDisplayPage() ? <SecondDisplay/> : <App/>)
