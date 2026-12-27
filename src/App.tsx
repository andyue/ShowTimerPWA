import DesktopPanes from './components/DesktopPanes'
import { useToolLayout } from './services/useToolLayout'
import { MarkControls } from './stores/MarkControls'
import { useShowTimerStore } from './stores/useShowTimerStore'
import { useTagFilter } from './services/useTagFilter'
import { useEffect, useEffectEvent, useState } from 'react'
import TimerPage from './pages/TimerPage'
import QMarkPage from './pages/QMarkPage'
import ToolsPage from './pages/ToolsPage'
import './App.css'

type PageName = 'tools' | 'timer' | 'qmarks'

function App() {
  const { undo, redo, project, addCueMark, setSelectedTagIds } = useShowTimerStore()
  const [enabled, setEnabled] = useState(false)
  const [ids, saveFilter] = useTagFilter(`qmarks:${project.projectId}`)
  const filter = ids.filter(id=>id==='untagged' || project.cueTags?.some(tag=>tag.id===id))
  function setFilter(next:string[]) {
    saveFilter(next)
    setSelectedTagIds(next.filter(id=>id!=='untagged'))
  }
  function add() { addCueMark(filter.filter(id=>id!=='untagged')) }
  const onSpace = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || document.hidden) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable ||
        target.closest('input, textarea, select, [role="textbox"], [role="dialog"], dialog'))) return
    if(event.ctrlKey || event.metaKey){
      const key=event.key.toLowerCase()
      if(key==='z'||(event.ctrlKey&&key==='y')){
        event.preventDefault()
        if(!event.repeat){ if(event.shiftKey||key==='y')redo();else undo() }
      }
      return
    }
    if(!enabled || event.code!=='Space' || event.shiftKey)return
    // Suppress native button activation even on repeats (including a focused GO).
    event.preventDefault()
    if (!event.repeat) add()
  })
  useEffect(()=>{
    const listener = (event:KeyboardEvent)=>onSpace(event)
    window.addEventListener('keydown',listener,true)
    return ()=>window.removeEventListener('keydown',listener,true)
  },[])
  const layout = useToolLayout()
  const [selectedPage, setSelectedPage] =
    useState<PageName>('timer')
  return (
    <MarkControls.Provider value={{enabled,toggle:()=>setEnabled(v=>!v),add,filter,setFilter}}>
    <main className="app">
      <DesktopPanes layout={layout} />
      <div className="mobile-layout">
        <div className="mobile-page">
          {selectedPage === 'tools' && <ToolsPage layout={layout} />}
          {selectedPage === 'timer' && <TimerPage />}
          {selectedPage === 'qmarks' && <QMarkPage />}
        </div>

        <nav className="tab-bar">
          <button
            className={selectedPage === 'tools' ? 'active' : ''}
            onClick={() => setSelectedPage('tools')}
            type="button"
          >
            Tools
          </button>

          <button
            className={selectedPage === 'timer' ? 'active' : ''}
            onClick={() => setSelectedPage('timer')}
            type="button"
          >
            Timer
          </button>

          <button
            className={selectedPage === 'qmarks' ? 'active' : ''}
            onClick={() => setSelectedPage('qmarks')}
            type="button"
          >
            Q Marks
          </button>
        </nav>
      </div>
    </main>
    </MarkControls.Provider>
  )
}

export default App
