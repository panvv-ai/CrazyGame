import '@fontsource-variable/manrope'
import React from 'react'
import ReactDOM from 'react-dom/client'

import '../../src/crazygame/i18n'
import App from './App'
import { initializeMobileRuntime } from '../../src/crazygame/mobileApi'
import { isNativeCrazyGame } from '../../src/crazygame/native'
import './styles.css'

if (isNativeCrazyGame()) {
  initializeMobileRuntime()
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
