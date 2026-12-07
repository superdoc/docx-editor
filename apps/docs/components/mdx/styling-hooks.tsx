import {
  deprecatedTokens,
  deprecationStatus,
  stylingHookAreaLabels,
  stylingHookSections,
  stylingHooks,
} from '@/lib/styling-hooks';
import styles from './styling-hooks.module.css';

function CodeList({ items }: { items: readonly string[] }) {
  if (!items.length) return <span aria-label='None'>—</span>;
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item}>
          <code>{item}</code>
        </li>
      ))}
    </ul>
  );
}

function VariableList({ items }: { items: readonly string[] }) {
  if (!items.length) return <CodeList items={items} />;
  return (
    <details className={styles.variables}>
      <summary>
        {items.length} {items.length === 1 ? 'variable' : 'variables'}
      </summary>
      <CodeList items={items} />
    </details>
  );
}

function Table({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div aria-label={label} className={`not-prose ${styles.scroll}`} role='region' tabIndex={0}>
      <table className={styles.table}>{children}</table>
    </div>
  );
}

export function StylingHooks() {
  return (
    <div data-styling-hooks='true'>
      {stylingHookSections.map(({ area, label, components }) => (
        <details id={`styling-hooks-${area}`} key={area} open>
          <summary>
            {label} <span>({components.length})</span>
          </summary>
          <Table label={`${label} styling hooks`}>
            <thead>
              <tr>
                <th scope='col'>Component</th>
                <th scope='col'>Hooks and variables</th>
              </tr>
            </thead>
            <tbody>
              {components.map((entry) => (
                <tr key={entry.component}>
                  <th scope='row'>{entry.component}</th>
                  <td>
                    <dl className={styles.hooks}>
                      <dt>Root</dt>
                      <dd>
                        <CodeList items={entry.root} />
                      </dd>
                      <dt>Parts</dt>
                      <dd>
                        <CodeList items={entry.parts} />
                      </dd>
                      <dt>Variables</dt>
                      <dd>
                        <VariableList items={entry.variables} />
                      </dd>
                    </dl>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </details>
      ))}
    </div>
  );
}

export function DeprecatedClassNames() {
  return (
    <Table label='Deprecated class names'>
      <thead>
        <tr>
          <th scope='col'>Deprecated class</th>
          <th scope='col'>Use instead</th>
          <th scope='col'>Area</th>
        </tr>
      </thead>
      <tbody>
        {stylingHooks.deprecatedClasses.map(({ name, replacement, area }) => (
          <tr key={`${area} ${name} ${replacement}`}>
            <td>
              <code>{name}</code>
            </td>
            <td>
              <code className={styles.selector}>{replacement}</code>
            </td>
            <td>{stylingHookAreaLabels[area]}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function DeprecatedTokenNames() {
  return (
    <Table label='Deprecated CSS variables'>
      <thead>
        <tr>
          <th scope='col'>Deprecated variable</th>
          <th scope='col'>Use instead</th>
        </tr>
      </thead>
      <tbody>
        {deprecatedTokens.map((token) => (
          <tr key={token.name}>
            <td>
              <code>{token.name}</code>
              <p className={styles.note}>{deprecationStatus(token)}</p>
            </td>
            <td>
              <code>{token.replacedBy}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
