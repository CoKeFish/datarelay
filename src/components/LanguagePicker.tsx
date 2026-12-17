import { Languages } from 'lucide-react'
import { changeLanguage, getLanguage, t, type Language } from '../i18n'

export function LanguagePicker() {
  const language = getLanguage()
  return (
    <label className="language-picker" title={t('Language')}>
      <Languages size={17} aria-hidden="true" />
      <span aria-hidden="true">{language.toUpperCase()}</span>
      <select
        aria-label={t('Language')}
        value={language}
        onChange={(event) => changeLanguage(event.target.value as Language)}
      >
        <option lang="en" value="en">
          English
        </option>
        <option lang="es" value="es">
          Español
        </option>
        <option lang="pt-BR" value="pt">
          Português (Brasil)
        </option>
      </select>
    </label>
  )
}
