# Spanish glossary

Spanish follows the interface of Microsoft Word in Spanish (Spain), the international Spanish that Office ships first.
Each row gives the English term, the term Word shows, and where Word shows it. The rest of the pack builds sentences
from these terms. A native speaker reviews the pack before it merges.

Sources, recorded on 2026-11-24:

- **Win**: Word for Microsoft 365 16.0.17928.20392 for Windows, with the `es-es` Office language pack and Spanish as the
  display language. Ribbon labels come from `CommandBars.GetLabelMso(<id>)`, menu commands from
  `CommandBars("<menu>")` captions, style names from `Style.NameLocal`, and dialog text from screenshots.
- **BB**: the `es-es` pack's `Document Parts\3082\16\Built-In Building Blocks.dotx`, watermark gallery.
- **Mac**: Word for Mac 16.115 `es.lproj` resources, used where Windows does not show the term.

## Commands and controls

| English                        | Word (es-ES)                          | Source                                         |
| ------------------------------ | ------------------------------------- | ---------------------------------------------- |
| Bold                           | Negrita                               | Win `Bold`                                     |
| Italic                         | Cursiva                               | Win `Italic`                                   |
| Underline                      | Subrayado                             | Win `Underline`                                |
| Strikethrough                  | Tachado                               | Win `Strikethrough`                            |
| Font                           | Fuente                                | Win `Font`                                     |
| Font size                      | Tamaño de fuente                      | Win `FontSize`                                 |
| Font color                     | Color de fuente                       | Win `FontColorPicker`                          |
| Highlight color                | Color de resaltado del texto          | Win `TextHighlightColorPicker`                 |
| Clear formatting               | Borrar formato                        | Win `ClearFormatting`                          |
| Format painter                 | Copiar formato                        | Win `FormatPainter`                            |
| Undo / Redo                    | Deshacer / Rehacer                    | Win `Undo`, `Redo`                             |
| Cut / Copy / Paste             | Cortar / Copiar / Pegar               | Win `Cut`, `Copy`, `Paste`                     |
| Bullets / Numbering            | Viñetas / Numeración                  | Win `BulletsGalleryWord`, `NumberingGalleryWord` |
| Decrease / Increase indent     | Disminuir sangría / Aumentar sangría  | Win `IndentDecreaseWord`, `IndentIncreaseWord`; the verbs alone name the number stepper |
| Align left / Center            | Alinear a la izquierda / Centrar      | Win `AlignLeft`, `AlignCenter`                 |
| Align right / Justify          | Alinear a la derecha / Justificar     | Win `AlignRight`, `AlignJustify`               |
| Left-to-right / Right-to-left  | De izquierda a derecha / De derecha a izquierda | Win `TextDirectionLeftToRight`, `TextDirectionRightToLeft` |
| Line spacing                   | Interlineado                          | Mac `Line Spacing`; Win ribbon: Espaciado entre líneas y párrafos |
| Show all (formatting marks)    | Mostrar todo                          | Win `ParagraphMarks`                           |
| Ruler                          | Regla                                 | Win `ViewRulerWord`                            |
| Zoom                           | Zoom                                  | Win `ZoomDialog`                               |
| Link                           | Vínculo                               | Win `HyperlinkInsert`                          |
| Edit link / Open link          | Editar vínculo / Abrir vínculo        | Win `HyperlinkEdit`, `HyperlinkOpen`           |
| Hyperlink                      | Hipervínculo                          | Win `CommandBars("Text")` Abrir hipervínculo   |
| Picture                        | Imagen                                | Mac `Picture`; Win `PicturesInsert`: Imágenes  |
| Insert table                   | Insertar tabla                        | Win `TableInsertDialogWord`                    |
| Table of contents              | Tabla de contenido                    | Win `TableOfContentsGallery`                   |
| Update field                   | Actualizar campos                     | Win `CommandBars("Fields")`                    |
| Page break                     | Salto de página                       | Win `PageBreakInsertWord`                      |
| Footnote                       | Nota al pie                           | Win `FootnoteInsert`: Insertar nota al pie     |
| Bookmark                       | Marcador                              | Win `BookmarkInsert`, dialog title             |
| Insert cross-reference         | Insertar referencias cruzadas         | Win context menu; dialog title Referencia cruzada |
| Watermark                      | Marca de agua                         | Win `WatermarkGallery`                         |
| Remove watermark               | Quitar marca de agua                  | Win `WatermarkRemove`                          |
| Page number(s)                 | Número de página / Números de página  | Win `HeaderFooterPageNumberInsert`, dialog title |
| Top of page / Bottom of page   | Principio de página / Final de página | Win `PageNumbersInHeaderInsertGallery`; Mac `Bottom of Page` |
| Show number on first page      | Número en la primera página           | Win Números de página dialog                   |
| Header / Footer                | Encabezado / Pie de página            | Win `HeaderInsertGallery`, `FooterInsertGallery` |
| Close header and footer        | Cerrar encabezado y pie de página     | Win `HeaderFooterClose`                        |
| Different first page           | Primera página diferente              | Win `HeaderFooterDifferentFirstPageWord`       |
| Header from top / Footer from bottom | Encabezado desde arriba / Pie de página desde abajo | Mac `Header from Top:`, `Footer from Bottom:` |
| Find / Replace                 | Buscar / Reemplazar                   | Win Buscar y reemplazar dialog                 |
| Replace all                    | Reemplazar todos                      | Win Buscar y reemplazar dialog                 |
| Match case                     | Coincidir mayúsculas y minúsculas     | Mac `Match case`                               |
| Keep source formatting         | Mantener formato de origen            | Win `PasteSourceFormatting`                    |
| Match destination formatting   | Hacer coincidir formato de destino    | Mac `Match Destination Formatting`             |
| Keep text only                 | Conservar solo texto                  | Win `PasteTextOnly`                            |
| Password / Incorrect password | Contraseña / Contraseña incorrecta | Mac `Password`, `Incorrect Password` |
| Enter password | Escriba la contraseña | Mac `Enter Password` |
| Disabled | Deshabilitado | Mac `Disabled` |
| Inches / Centimeters (units) | pulg. / cm | Mac `Inches`: Pulgadas; abbreviation per Microsoft's Spanish style guide |
| Ignore (spelling)              | Omitir                                | Mac `Ignore`                                   |
| No suggestions                 | No hay sugerencias                    | Mac `No suggestions`                           |

## Tables

| English                    | Word (es-ES)                  | Source                                  |
| -------------------------- | ----------------------------- | --------------------------------------- |
| Table properties           | Propiedades de tabla          | Win context menu and dialog title       |
| Insert row above / below   | Insertar encima / debajo      | Win `TableRowsInsertAboveWord`, `TableRowsInsertBelowWord` |
| Insert column left / right | Insertar a la izquierda / a la derecha | Win `TableColumnsInsertLeft`, `TableColumnsInsertRight` |
| Delete row / column        | Eliminar filas / columnas     | Win `TableRowsDelete`, `TableColumnsDelete` |
| Delete table               | Eliminar tabla                | Win `TableDelete`                       |
| Merge cells                | Combinar celdas               | Mac `Merge Cells`                       |
| Split cells                | Dividir celdas                | Win dialog title                        |
| Split table                | Dividir tabla                 | Win `TableSplitTable`                   |
| Number of columns / rows   | Número de columnas / filas    | Mac Split Cells dialog                  |
| Borders / Shading          | Bordes / Sombreado            | Win `BordersSelectionGallery`, `ShadingColorPicker` |
| All / outside / inside borders | Todos los bordes / Bordes externos / Bordes internos | Win `BordersAll`; Mac |
| Cell margins               | Márgenes de celda             | Mac `Cell Margins`                      |

SuperDoc names each new row and column, so "Insertar fila encima" and "Insertar columna a la izquierda" add the noun to
Word's ribbon label.

## Review and comments

| English                    | Word (es-ES)                  | Source                                   |
| -------------------------- | ----------------------------- | ---------------------------------------- |
| Track changes              | Control de cambios            | Win `ReviewTrackChanges`                 |
| Accept change              | Aceptar cambio                | Win `CommandBars("Track Changes")`       |
| Reject change              | Rechazar cambio               | Win `ReviewRejectChange`                 |
| Comment / New comment      | Comentario / Nuevo comentario | Win `InsertNewComment`, `ReviewNewComment` |
| Reply                      | Responder                     | Win comment card (placeholder Respuesta) |
| Resolve comment            | Resolver el comentario        | Win `CommandBars("Comment")`             |
| Reopen comment             | Volver a abrir el comentario  | Mac `Reopen Comment`                     |
| Comment thread             | Hilo de comentarios           | Mac `Comment thread`; Win thread menu: Resolver el hilo |
| Deleted: / Inserted:       | Eliminado: / Insertado:       | Win markup balloon (Eliminado: with); Mac `Inserted` |
| Formatted:                 | Con formato:                  | Mac `Formatted Table`: Tabla con formato |
| Moved / Moved up / down    | Movido / Subido / Bajado      | Mac                                      |
| Editing / Reviewing / Viewing (modes) | Edición / Revisión / Visualización | Win Edición mode button; Mac `Reviewing`, `Viewing` |

## Watermark dialog and presets

| English                    | Word (es-ES)          | Source                         |
| -------------------------- | --------------------- | ------------------------------ |
| No watermark               | Sin marca de agua     | Win Marca de agua impresa      |
| Picture                    | Imagen                | Win Marca de agua de imagen    |
| Select picture             | Seleccionar imagen    | Win Seleccionar imagen...      |
| Scale                      | Escala                | Win                            |
| Washout                    | Decolorar             | Win                            |
| Auto                       | Automático            | Win Autom., Automático         |
| DRAFT                      | BORRADOR              | BB `BORRADOR 1`                |
| CONFIDENTIAL               | CONFIDENCIAL          | BB `CONFIDENCIAL 1`            |
| DO NOT COPY                | NO COPIAR             | BB `NO COPIAR 1`               |

## Built-in style names

| English (`w:name`)       | Word (es-ES)                | Source                |
| ------------------------ | --------------------------- | --------------------- |
| Normal                   | Normal                      | Win `Style.NameLocal` |
| No Spacing               | Sin espaciado               | Win `Style.NameLocal` |
| Heading 1–9              | Título 1–9                  | Win `Style.NameLocal` |
| Title                    | Título                      | Win `Style.NameLocal` |
| Subtitle                 | Subtítulo                   | Win `Style.NameLocal` |
| Subtle Emphasis          | Énfasis sutil               | Win `Style.NameLocal` |
| Emphasis                 | Énfasis                     | Win `Style.NameLocal` |
| Intense Emphasis         | Énfasis intenso             | Win `Style.NameLocal` |
| Strong                   | Texto en negrita            | Win `Style.NameLocal` |
| Quote                    | Cita                        | Win `Style.NameLocal` |
| Intense Quote            | Cita destacada              | Win `Style.NameLocal` |
| Subtle Reference         | Referencia sutil            | Win `Style.NameLocal` |
| Intense Reference        | Referencia intensa          | Win `Style.NameLocal` |
| Book Title               | Título del libro            | Win `Style.NameLocal` |
| List Paragraph           | Párrafo de lista            | Win `Style.NameLocal` |
| Caption                  | Descripción                 | Win `Style.NameLocal` |
| TOC Heading              | Título TDC                  | Win `Style.NameLocal` |
| TOC 1–9                  | TDC 1–9                     | Win `Style.NameLocal` |
| Header                   | Encabezado                  | Win `Style.NameLocal` |
| Footer                   | Pie de página               | Win `Style.NameLocal` |
| Hyperlink                | Hipervínculo                | Win `Style.NameLocal` |
| FollowedHyperlink        | Hipervínculo visitado       | Win `Style.NameLocal` |
| Footnote Text            | Texto nota pie              | Win `Style.NameLocal` |
| Footnote Reference       | Ref. de nota al pie         | Win `Style.NameLocal` |
| Endnote Text             | Texto nota al final         | Win `Style.NameLocal` |
| Endnote Reference        | Ref. de nota al final       | Win `Style.NameLocal` |
| Comment Text             | Texto comentario            | Win `Style.NameLocal` |
| Comment Reference        | Ref. de comentario          | Win `Style.NameLocal` |
| Default Paragraph Font   | Fuente de párrafo predeter. | Win `Style.NameLocal` |
| Normal Table             | Tabla normal                | Win `Style.NameLocal` |
| Table Grid               | Tabla con cuadrícula        | Win `Style.NameLocal` |
| Bibliography             | Bibliografía                | Win `Style.NameLocal` |
| Body Text                | Texto independiente         | Win `Style.NameLocal` |
| Plain Text               | Texto sin formato           | Win `Style.NameLocal` |
| Block Text               | Texto de bloque             | Win `Style.NameLocal` |
| List Bullet              | Lista con viñetas           | Win `Style.NameLocal` |
| List Number              | Lista con números           | Win `Style.NameLocal` |
| Page Number              | Número de página            | Win `Style.NameLocal` |
| Line Number              | Número de línea             | Win `Style.NameLocal` |
| Table of Figures         | Tabla de ilustraciones      | Win `Style.NameLocal` |
| Index Heading            | Título de índice            | Win `Style.NameLocal` |
| Macro Text               | Texto macro                 | Win `Style.NameLocal` |

## Terms Word does not show

SuperDoc-only text (collaboration, loading, AI, accessible names, error messages) uses Word's words for the objects it
names and the forms Microsoft's Spanish style guide sets: formal *usted*, sentence case, "Inténtelo de nuevo" for retry
prompts, and a space before `%`.
