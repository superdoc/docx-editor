export function CustomUiArchitecture() {
  return (
    <figure
      data-docs-demo='CustomUiArchitecture'
      aria-labelledby='sd-cui-arch-title'
      className='sd-cui-arch'
      role='img'
    >
      <p className='sd-cui-arch-a11y' id='sd-cui-arch-title'>
        A SuperDoc editor renders a DOCX document in the centre. A toolbar above it and a comments panel beside it are
        rendered by the application. Reactive state — selection, command state, and comments — flows out of the editor
        to those controls, and commands and document operations flow back in.
      </p>

      <div className='sd-cui-arch-panel sd-cui-arch-yours sd-cui-arch-toolbar'>
        <h3>Your toolbar</h3>
        <div aria-hidden='true' className='sd-cui-arch-buttons'>
          <span className='sd-cui-arch-btn sd-cui-arch-btn-on' />
          <span className='sd-cui-arch-btn' />
          <span className='sd-cui-arch-btn' />
        </div>
      </div>

      <div className='sd-cui-arch-row'>
        <div className='sd-cui-arch-editor'>
          <div aria-hidden='true' className='sd-cui-arch-chrome'>
            <span className='sd-cui-arch-dot' />
            <span className='sd-cui-arch-dot' />
            <span className='sd-cui-arch-dot' />
          </div>
          <div aria-hidden='true' className='sd-cui-arch-canvas'>
            <div className='sd-cui-arch-page'>
              <span className='sd-cui-arch-line' style={{ width: '85%' }} />
              <span className='sd-cui-arch-line sd-cui-arch-line-selected' style={{ width: '60%' }} />
              <span className='sd-cui-arch-line' style={{ width: '92%' }} />
              <span className='sd-cui-arch-line' style={{ width: '74%' }} />
            </div>
          </div>
          <p className='sd-cui-arch-caption'>SuperDoc renders the document, layout, selection, and editing</p>
        </div>

        <div className='sd-cui-arch-panel sd-cui-arch-yours'>
          <h3>Your comments panel</h3>
          <p>renders from the comments snapshot</p>
        </div>
      </div>

      <div className='sd-cui-arch-flows'>
        <p className='sd-cui-arch-flow'>
          <span aria-hidden='true'>↑</span> <b>state out</b> — selection, command state, comments
        </p>
        <p className='sd-cui-arch-flow'>
          <span aria-hidden='true'>↓</span> <b>actions in</b> — commands and document operations
        </p>
      </div>
    </figure>
  );
}
