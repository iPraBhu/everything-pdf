import { NavLink, Link } from 'react-router-dom'
import { Home, LayoutGrid, PanelsTopLeft, CircleHelp, Moon, Sun, Monitor } from 'lucide-react'
import { useTheme } from './ThemeProvider'
import { BrandMark } from './BrandMark'
import { SessionFilesPanel } from './SessionFilesPanel'

const themeIcons = { light: Sun, dark: Moon, system: Monitor } as const

const navItems = [
  { name: 'Home', path: '/', icon: Home },
  { name: 'Tools', path: '/tools', icon: LayoutGrid },
  { name: 'Editor', path: '/editor', icon: PanelsTopLeft },
  { name: 'Help', path: '/help', icon: CircleHelp }
]

export function Navigation() {
  const { theme, setTheme } = useTheme()
  const ThemeIcon = themeIcons[theme]
  const themes = ['light', 'dark', 'system'] as const
  const nextTheme = themes[(themes.indexOf(theme) + 1) % themes.length]

  return (
    <header className="site-header relative z-20">
      <div className="site-header-inner">
        <Link to="/" className="site-brand" aria-label="Everything PDF home">
          <BrandMark className="h-8 w-8 shrink-0" alt="" />
          <span className="max-[359px]:text-base">Everything<span className="site-brand-accent">PDF</span></span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          {navItems.map(({ name, path, icon: Icon }) => (
            <NavLink key={path} to={path} end={path === '/'} className="site-nav-link">
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{name}</span>
            </NavLink>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-self-end gap-1 sm:gap-2 md:col-start-3">
          <SessionFilesPanel />
          <button
            type="button"
            onClick={() => setTheme(nextTheme)}
            className="btn btn-secondary size-11 shrink-0 p-0"
            aria-label={`Theme: ${theme}. Switch to ${nextTheme}`}
            title={`Switch to ${nextTheme} theme`}
          >
            <ThemeIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  )
}
