import { deprecationStatus, noDeclaredDefault, themeTokenFamilies, type ThemeToken } from '@/lib/theme-token-reference';

function TokenRow({ token }: { token: ThemeToken }) {
  return (
    <tr data-deprecated={token.replacedBy ? 'true' : undefined}>
      <td>
        <code>{token.name}</code>
      </td>
      <td>{token.default === null ? noDeclaredDefault : <code>{token.default}</code>}</td>
      <td>
        {token.replacedBy ? (
          <>
            {deprecationStatus(token)} Use <code>{token.replacedBy}</code>.
          </>
        ) : null}
      </td>
    </tr>
  );
}

export function ThemeTokenReference() {
  return (
    <div className='sd-theme-token-reference' data-theme-token-reference='true'>
      {themeTokenFamilies.map(({ family, label, tokens }) => (
        <details id={`theme-tokens-${family}`} key={family}>
          <summary>
            {label} <span>({tokens.length})</span>
          </summary>
          <table>
            <thead>
              <tr>
                <th scope='col'>Variable</th>
                <th scope='col'>Default</th>
                <th scope='col'>Notes</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((token) => (
                <TokenRow key={token.name} token={token} />
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </div>
  );
}
