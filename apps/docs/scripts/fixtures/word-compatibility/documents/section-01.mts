import {
  ARABIC,
  BOLD,
  border,
  example,
  font,
  group,
  ITALIC,
  item,
  JAPANESE,
  plain,
  replaceOnce,
  run,
  shading,
  size,
  SUB,
  SUP,
  sym,
  type SectionDocuments,
} from './helpers.mts';

const highlight = (color: string) => example(`<w:highlight w:val="${color}"/>`, `${color} highlight`);
const fitText = (twips: number, id: number) => `<w:fitText w:val="${twips}" w:id="${id}"/>`;

const NARROW_COLUMN =
  '<w:pBdr><w:left w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/><w:right w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/></w:pBdr><w:ind w:left="360" w:right="5400"/>';
const SOFT_HYPHEN = '<w:softHyphen/>';
const ZERO_WIDTH_SPACE = '​';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '1.01',
      slug: 'bold-italic',
      title: 'Bold, italic, bold-italic test',
      groups: [
        group(
          'Bold and italic',
          example(BOLD, 'bold'),
          example(ITALIC, 'italic'),
          example(BOLD + ITALIC, 'bold italic'),
          item('I am ', run(BOLD, 'bold with '), run(BOLD + ITALIC, 'bold italic'), run(BOLD, ' inside'), ' example.'),
          example(BOLD + ITALIC + size(36), '18 pt bold italic'),
        ),
        group(
          'Complex script bold and italic',
          item('I am ', run('<w:bCs/><w:rtl/>', ARABIC), ' complex script bold (w:bCs) example.'),
          item('I am ', run('<w:iCs/><w:rtl/>', ARABIC), ' complex script italic (w:iCs) example.'),
          item('I am ', run('<w:b/><w:i/><w:rtl/>', ARABIC), ' with only Latin bold and italic (w:b, w:i) example.'),
        ),
        group(
          'Turned off inside bold text',
          item(
            run(BOLD, 'I am bold, '),
            run('<w:b w:val="0"/><w:bCs w:val="0"/>', 'not bold'),
            run(BOLD, ', and bold again'),
            ' example.',
          ),
          item(
            run(ITALIC, 'I am italic, '),
            run('<w:i w:val="0"/><w:iCs w:val="0"/>', 'not italic'),
            run(ITALIC, ', and italic again'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.02',
      slug: 'underline-styles',
      title: 'Underline styles test',
      groups: [
        group(
          'Underline styles',
          example('<w:u w:val="single"/>', 'single underline'),
          example('<w:u w:val="double"/>', 'double underline'),
          example('<w:u w:val="thick"/>', 'thick underline'),
          example('<w:u w:val="dotted"/>', 'dotted underline'),
          example('<w:u w:val="dash"/>', 'dashed underline'),
          example('<w:u w:val="dotDash"/>', 'dot-dash underline'),
          example('<w:u w:val="dotDotDash"/>', 'dot-dot-dash underline'),
          example('<w:u w:val="wave"/>', 'wavy underline'),
          example('<w:u w:val="wavyDouble"/>', 'double wavy underline'),
          example('<w:u w:val="words"/>', 'words only underline'),
        ),
        group(
          'Underline color',
          example('<w:u w:val="single" w:color="FF0000"/>', 'red single underline'),
          example('<w:u w:val="double" w:color="1355FF"/>', 'blue double underline'),
          example('<w:u w:val="wave" w:color="00A651"/>', 'green wavy underline'),
          example('<w:u w:val="dotted" w:color="7B2FBE"/>', 'purple dotted underline'),
          example('<w:u w:val="thick" w:color="F28C28"/>', 'orange thick underline'),
          example('<w:color w:val="1355FF"/><w:u w:val="single" w:color="FF0000"/>', 'blue text with red underline'),
          example('<w:color w:val="1355FF"/><w:u w:val="single"/>', 'blue text with auto underline'),
        ),
      ],
    },
    {
      rowId: '1.03',
      slug: 'strikethrough-styles',
      title: 'Strikethrough styles test',
      groups: [
        group(
          'Strikethrough',
          example('<w:strike/>', 'strikethrough'),
          example(`${BOLD}<w:strike/>`, 'bold strikethrough'),
          example('<w:strike/><w:color w:val="FF0000"/>', 'red strikethrough'),
          example('<w:strike/><w:u w:val="single"/>', 'underlined strikethrough'),
        ),
        group(
          'Double strikethrough',
          example('<w:dstrike/>', 'double strikethrough'),
          example(`${BOLD}<w:dstrike/>`, 'bold double strikethrough'),
          example('<w:dstrike/><w:color w:val="FF0000"/>', 'red double strikethrough'),
          example('<w:dstrike/><w:u w:val="single"/>', 'underlined double strikethrough'),
        ),
        group(
          'Single compared with double at 18 pt',
          example(`<w:strike/>${size(36)}`, 'single'),
          example(`<w:dstrike/>${size(36)}`, 'double'),
        ),
        group(
          'Across spaces and tabs',
          example('<w:strike/>', 'struck   across   spaces'),
          item(
            'I am ',
            { xml: '<w:r><w:rPr><w:strike/></w:rPr><w:t>struck before</w:t><w:tab/><w:t>and after a tab</w:t></w:r>' },
            ' example.',
          ),
          item(
            'I am ',
            {
              xml: '<w:r><w:rPr><w:dstrike/></w:rPr><w:t>double struck before</w:t><w:tab/><w:t>and after a tab</w:t></w:r>',
            },
            ' example.',
          ),
        ),
        group(
          'Turned off inside struck text',
          item(
            run('<w:strike/>', 'I am struck, '),
            run('<w:strike w:val="0"/>', 'not struck'),
            run('<w:strike/>', ', and struck again'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.05',
      slug: 'subscript-superscript',
      title: 'Subscript and superscript test',
      groups: [
        group(
          'Superscript',
          item('I am E = mc', run(SUP, '2'), ' superscript example.'),
          item('I am x', run(SUP, '2'), ' + y', run(SUP, '2'), ' = z', run(SUP, '2'), ' superscript example.'),
          item('I am 1', run(SUP, 'st'), ', 2', run(SUP, 'nd'), ' and 3', run(SUP, 'rd'), ' ordinal example.'),
          item('I am a trademark', run(SUP, 'TM'), ' example.'),
        ),
        group(
          'Subscript',
          item('I am H', run(SUB, '2'), 'O subscript example.'),
          item('I am C', run(SUB, '6'), 'H', run(SUB, '12'), 'O', run(SUB, '6'), ' subscript example.'),
          item('I am x', run(SUB, 'i'), ' + x', run(SUB, 'j'), ' subscript example.'),
        ),
        group(
          'At 18 pt',
          item(
            run(size(36), 'I am H'),
            run(size(36) + SUB, '2'),
            run(size(36), 'O and E = mc'),
            run(size(36) + SUP, '2'),
            run(size(36), ' example.'),
          ),
        ),
      ],
    },
    {
      rowId: '1.06',
      slug: 'raised-lowered-position',
      title: 'Raised and lowered position test',
      groups: [
        group(
          'Raised',
          example('<w:position w:val="6"/>', 'raised 3 pt'),
          example('<w:position w:val="12"/>', 'raised 6 pt'),
        ),
        group(
          'Lowered',
          example('<w:position w:val="-6"/>', 'lowered 3 pt'),
          example('<w:position w:val="-12"/>', 'lowered 6 pt'),
        ),
        group(
          'Mixed in one line',
          item(
            'I am ',
            run('<w:position w:val="6"/>', 'w'),
            run('<w:position w:val="-6"/>', 'a'),
            run('<w:position w:val="6"/>', 'v'),
            run('<w:position w:val="-6"/>', 'y'),
            ' text example.',
          ),
          item(
            'I am ',
            run(`<w:position w:val="8"/>${size(16)}`, 'small raised'),
            ' text that keeps its size example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.07',
      slug: 'font-family',
      title: 'Font family test',
      groups: [
        group(
          'Font families',
          ...[
            'Arial',
            'Times New Roman',
            'Georgia',
            'Courier New',
            'Verdana',
            'Trebuchet MS',
            'Calibri',
            'Cambria',
          ].map((name) => example(font(name), name)),
        ),
        group(
          'Script-specific fonts',
          item(
            'I am ',
            run(
              '<w:rFonts w:eastAsia="MS Mincho" w:hint="eastAsia"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/>',
              JAPANESE,
            ),
            ' East Asian font (MS Mincho) example.',
          ),
          item(
            'I am ',
            run('<w:rFonts w:cs="Times New Roman"/><w:rtl/>', ARABIC),
            ' complex script font (Times New Roman) example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.08',
      slug: 'font-size',
      title: 'Font size test',
      groups: [
        group(
          'Font sizes',
          ...[16, 20, 21, 24, 28, 36, 48, 72].map((halfPoints) => example(size(halfPoints), `${halfPoints / 2} pt`)),
        ),
        group(
          'Complex script size',
          item(
            'I am ',
            run('<w:sz w:val="24"/><w:szCs w:val="40"/><w:rtl/>', ARABIC),
            ' 20 pt complex script (w:szCs) example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.09',
      slug: 'text-color',
      title: 'Text color test',
      groups: [
        group(
          'RGB colors',
          example('<w:color w:val="FF0000"/>', 'red text'),
          example('<w:color w:val="00A651"/>', 'green text'),
          example('<w:color w:val="1355FF"/>', 'blue text'),
          example('<w:color w:val="7B2FBE"/>', 'purple text'),
          example('<w:color w:val="F28C28"/>', 'orange text'),
          example('<w:color w:val="6B7280"/>', 'gray text'),
        ),
        group(
          'Theme colors',
          example('<w:color w:val="156082" w:themeColor="accent1"/>', 'Accent 1 theme color'),
          example('<w:color w:val="E97132" w:themeColor="accent2"/>', 'Accent 2 theme color'),
          example('<w:color w:val="4EA72E" w:themeColor="accent6"/>', 'Accent 6 theme color'),
          example('<w:color w:val="0E2841" w:themeColor="text2"/>', 'Text 2 theme color'),
        ),
        group(
          'Theme tints and shades',
          example('<w:color w:val="46B1E1" w:themeColor="accent1" w:themeTint="99"/>', 'Accent 1, lighter 40%'),
          example('<w:color w:val="C1E5F5" w:themeColor="accent1" w:themeTint="33"/>', 'Accent 1, lighter 80%'),
          example('<w:color w:val="104861" w:themeColor="accent1" w:themeShade="BF"/>', 'Accent 1, darker 25%'),
          example('<w:color w:val="0B3041" w:themeColor="accent1" w:themeShade="80"/>', 'Accent 1, darker 50%'),
        ),
        group('Automatic color', example('<w:color w:val="auto"/>', 'automatic color')),
      ],
    },
    {
      rowId: '1.10',
      slug: 'highlight',
      title: 'Highlight test',
      groups: [
        group(
          'Bright highlights',
          ...['yellow', 'green', 'cyan', 'magenta', 'blue', 'red', 'lightGray'].map(highlight),
        ),
        group(
          'Dark highlights',
          ...['darkBlue', 'darkCyan', 'darkGreen', 'darkMagenta', 'darkRed', 'darkYellow', 'darkGray', 'black'].map(
            highlight,
          ),
        ),
      ],
    },
    {
      rowId: '1.11',
      slug: 'character-shading',
      title: 'Character shading test',
      groups: [
        group(
          'Solid fills',
          example(shading('FFF2CC'), 'light yellow shading'),
          example(shading('D9E2F3'), 'light blue shading'),
          example(shading('E2EFDA'), 'light green shading'),
          example('<w:shd w:val="solid" w:color="1355FF" w:fill="auto"/>', 'solid blue pattern'),
        ),
        group(
          'Patterns',
          example('<w:shd w:val="pct15" w:color="auto" w:fill="FFFFFF"/>', 'Word Character Shading (15% gray)'),
          example('<w:shd w:val="pct25" w:color="1355FF" w:fill="FFFFFF"/>', '25% blue pattern'),
          example('<w:shd w:val="pct50" w:color="auto" w:fill="FFFFFF"/>', '50% gray pattern'),
          example('<w:shd w:val="horzStripe" w:color="1355FF" w:fill="FFFFFF"/>', 'horizontal stripe pattern'),
          example('<w:shd w:val="diagCross" w:color="FF0000" w:fill="FFFFFF"/>', 'diagonal cross pattern'),
        ),
        group(
          'Theme fill',
          example(
            '<w:shd w:val="clear" w:color="auto" w:fill="C1E5F5" w:themeFill="accent1" w:themeFillTint="33"/>',
            'Accent 1, lighter 80% shading',
          ),
        ),
      ],
    },
    {
      rowId: '1.12',
      slug: 'character-borders',
      title: 'Character borders test',
      groups: [
        group(
          'Border styles',
          example(border('single', 4), 'single 1/2 pt border'),
          example(border('single', 12, 'FF0000'), 'red 1 1/2 pt border'),
          example(border('double', 6), 'double border'),
          example(border('dotted', 8), 'dotted border'),
          example(border('dashed', 8), 'dashed border'),
          example(border('thick', 18), 'thick border'),
          example(border('single', 8, 'auto', ' w:shadow="1"'), 'shadowed border'),
          example(border('single', 8, '1355FF') + shading('FFF2CC'), 'bordered and shaded'),
        ),
        group(
          'Adjacent runs',
          item(
            'I am ',
            run(border('single', 8), 'two runs'),
            run(border('single', 8), ' sharing one border'),
            ' example.',
          ),
          item(
            'I am ',
            run(border('single', 8), 'two'),
            ' ',
            run(border('single', 8), 'separate'),
            ' borders example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.13',
      slug: 'inverse-text',
      title: 'Inverse text test',
      groups: [
        group(
          'Explicit white on black',
          example(`<w:color w:val="FFFFFF"/>${shading('000000')}`, 'white text on black shading'),
        ),
        group(
          'Automatic color on dark fills',
          example(`<w:color w:val="auto"/>${shading('000000')}`, 'automatic color on black shading'),
          example(`<w:color w:val="auto"/>${shading('1F3864')}`, 'automatic color on navy shading'),
          example(`<w:color w:val="auto"/>${shading('C00000')}`, 'automatic color on dark red shading'),
          example(shading('000000'), 'inherited automatic color on black shading'),
          example('<w:highlight w:val="black"/>', 'automatic color on black highlight'),
        ),
        group(
          'Automatic color on a light fill',
          example(`<w:color w:val="auto"/>${shading('D9E2F3')}`, 'automatic color on light blue shading'),
        ),
      ],
    },
    {
      rowId: '1.14',
      slug: 'all-caps-small-caps',
      title: 'All caps and small caps test',
      groups: [
        group(
          'All caps',
          example('<w:caps/>', 'all caps typed in lowercase'),
          example('<w:caps/>', 'All Caps Typed In Title Case'),
          example(`${BOLD}<w:caps/>`, 'bold all caps'),
        ),
        group(
          'Small caps',
          example('<w:smallCaps/>', 'Small Caps Typed In Title Case'),
          example('<w:smallCaps/>', 'small caps typed in lowercase'),
          example(`${BOLD}<w:smallCaps/>`, 'Bold Small Caps'),
          example(`<w:smallCaps/>${size(36)}`, '18 pt Small Caps'),
        ),
        group(
          'Turned off inside caps text',
          item(run('<w:caps/>', 'I am all caps, '), run('<w:caps w:val="0"/>', 'then not'), ' example.'),
        ),
      ],
    },
    {
      rowId: '1.16',
      slug: 'hidden-text',
      title: 'Hidden text test',
      groups: [
        group(
          'Hidden runs',
          item('I am visible text', run('<w:vanish/>', ' [HIDDEN RUN]'), ' with a hidden run example.'),
          item(run('<w:vanish/>', '[HIDDEN START] '), 'I am a sentence that starts with a hidden run example.'),
          item('I am a sentence that ends with a hidden run example.', run('<w:vanish/>', ' [HIDDEN END]')),
        ),
        group(
          'Hidden paragraph',
          plain(['I am the paragraph before a hidden paragraph.']),
          plain([run('<w:vanish/>', 'I am a hidden paragraph; my paragraph mark is hidden too.')], {
            markRPr: '<w:vanish/>',
          }),
          plain(['I am the paragraph after a hidden paragraph.']),
        ),
        group(
          'Hidden paragraph mark (style separator)',
          plain([run(BOLD, 'I am a run-in heading.')], { markRPr: '<w:vanish/><w:specVanish/>' }),
          plain([' I am body text that continues on the heading line.']),
        ),
      ],
    },
    {
      rowId: '1.18',
      slug: 'character-spacing',
      title: 'Character spacing test',
      groups: [
        group('Normal', example('', 'normal spacing')),
        group(
          'Expanded',
          example('<w:spacing w:val="20"/>', 'expanded by 1 pt'),
          example('<w:spacing w:val="60"/>', 'expanded by 3 pt'),
          example(`<w:spacing w:val="40"/>${size(36)}`, '18 pt expanded by 2 pt'),
        ),
        group(
          'Condensed',
          example('<w:spacing w:val="-10"/>', 'condensed by 0.5 pt'),
          example('<w:spacing w:val="-20"/>', 'condensed by 1 pt'),
          example(`<w:spacing w:val="-30"/>${size(36)}`, '18 pt condensed by 1.5 pt'),
        ),
      ],
    },
    {
      rowId: '1.19',
      slug: 'character-width-scaling',
      title: 'Character width scaling test',
      groups: [
        group(
          'Width scaling',
          ...[33, 50, 80, 100, 150, 200].map((percent) => example(`<w:w w:val="${percent}"/>`, `${percent}% width`)),
        ),
        group('At 18 pt', example(`<w:w w:val="150"/>${size(36)}`, '18 pt 150% width')),
      ],
    },
    {
      rowId: '1.20',
      slug: 'fit-text',
      title: 'Fit text test',
      groups: [
        group(
          'Stretched and squeezed',
          item('I am ', run(fitText(2880, 1), 'stretched'), ' to 2 inches example.'),
          item('I am ', run(fitText(1440, 2), 'a long phrase squeezed'), ' into 1 inch example.'),
        ),
        group(
          'Form labels fitted to one width',
          item(run(fitText(1440, 3), 'Name'), ': ____________________'),
          item(run(fitText(1440, 4), 'Address'), ': ____________________'),
          item(run(fitText(1440, 5), 'Phone number'), ': ____________________'),
        ),
      ],
    },
    {
      rowId: '1.21',
      slug: 'kerning',
      title: 'Kerning test',
      groups: [
        group(
          'Kerning on for 1 pt and larger',
          ...['AVATAR WAVE', 'To Yo Wa Te', 'Typography'].map((text) =>
            item(run(`<w:kern w:val="2"/>${size(56)}`, text)),
          ),
        ),
        group('Kerning off', ...['AVATAR WAVE', 'To Yo Wa Te', 'Typography'].map((text) => item(run(size(56), text)))),
      ],
    },
    {
      rowId: '1.22',
      slug: 'opentype-features',
      title: 'OpenType features test',
      groups: [
        group(
          'Ligatures (Calibri)',
          example(`${font('Calibri')}${size(36)}<w14:ligatures w14:val="standard"/>`, 'office affluent fifty'),
          example(`${font('Calibri')}${size(36)}<w14:ligatures w14:val="none"/>`, 'office affluent fifty'),
        ),
        group(
          'Number forms (Calibri)',
          example(`${font('Calibri')}${size(36)}<w14:numForm w14:val="oldStyle"/>`, 'old-style 0123456789'),
          example(`${font('Calibri')}${size(36)}<w14:numForm w14:val="lining"/>`, 'lining 0123456789'),
        ),
        group(
          'Number spacing (Calibri)',
          example(`${font('Calibri')}${size(36)}<w14:numSpacing w14:val="tabular"/>`, 'tabular 1111 8888'),
          example(`${font('Calibri')}${size(36)}<w14:numSpacing w14:val="proportional"/>`, 'proportional 1111 8888'),
        ),
        group(
          'Stylistic sets and contextual alternates (Gabriola)',
          example(
            `${font('Gabriola')}${size(40)}<w14:stylisticSets><w14:styleSet w14:id="6"/></w14:stylisticSets>`,
            'stylistic set 6',
          ),
          example(`${font('Gabriola')}${size(40)}<w14:cntxtAlts/>`, 'contextual alternates'),
        ),
      ],
    },
    {
      rowId: '1.23',
      slug: 'classic-effects',
      title: 'Classic text effects test',
      groups: [
        group(
          'Classic effects at 20 pt',
          example(`<w:outline/>${size(40)}`, 'outline'),
          example(`<w:shadow/>${size(40)}`, 'shadow'),
          example(`<w:emboss/>${size(40)}`, 'emboss'),
          example(`<w:imprint/>${size(40)}`, 'engrave'),
          example(`<w:outline/><w:shadow/>${size(40)}`, 'outline with shadow'),
          example(`${BOLD}<w:outline/><w:color w:val="1355FF"/>${size(40)}`, 'blue bold outline'),
        ),
      ],
    },
    {
      rowId: '1.24',
      slug: 'word-2010-text-effects',
      title: 'Word 2010 text effects test',
      groups: [
        group(
          'Text effects at 24 pt',
          example(
            `${BOLD}${size(48)}<w14:glow w14:rad="101600"><w14:schemeClr w14:val="accent1"><w14:alpha w14:val="60000"/><w14:satMod w14:val="175000"/></w14:schemeClr></w14:glow>`,
            'glow',
          ),
          example(
            `${BOLD}${size(48)}<w14:shadow w14:blurRad="50800" w14:dist="38100" w14:dir="2700000" w14:sx="100000" w14:sy="100000" w14:kx="0" w14:ky="0" w14:algn="tl"><w14:srgbClr w14:val="000000"><w14:alpha w14:val="60000"/></w14:srgbClr></w14:shadow>`,
            'shadow',
          ),
          example(
            `${BOLD}${size(48)}<w14:reflection w14:blurRad="6350" w14:stA="55000" w14:stPos="0" w14:endA="300" w14:endPos="45500" w14:dist="0" w14:dir="5400000" w14:fadeDir="5400000" w14:sx="100000" w14:sy="-100000" w14:kx="0" w14:ky="0" w14:algn="bl"/>`,
            'reflection',
          ),
          example(
            `${BOLD}${size(48)}<w14:textOutline w14:w="9525" w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"><w14:solidFill><w14:srgbClr w14:val="1355FF"/></w14:solidFill><w14:prstDash w14:val="solid"/><w14:round/></w14:textOutline><w14:textFill><w14:noFill/></w14:textFill>`,
            'outline',
          ),
          example(
            `${BOLD}${size(48)}<w14:textFill><w14:gradFill><w14:gsLst><w14:gs w14:pos="0"><w14:srgbClr w14:val="1355FF"/></w14:gs><w14:gs w14:pos="100000"><w14:srgbClr w14:val="9333EA"/></w14:gs></w14:gsLst><w14:lin w14:ang="0" w14:scaled="0"/></w14:gradFill></w14:textFill>`,
            'gradient fill',
          ),
          example(
            `${BOLD}${size(48)}<w14:scene3d><w14:camera w14:prst="orthographicFront"/><w14:lightRig w14:rig="threePt" w14:dir="t"><w14:rot w14:lat="0" w14:lon="0" w14:rev="0"/></w14:lightRig></w14:scene3d><w14:props3d w14:extrusionH="0" w14:contourW="0" w14:prstMaterial="warmMatte"><w14:bevelT w14:w="38100" w14:h="38100" w14:prst="circle"/></w14:props3d>`,
            '3-D bevel',
          ),
        ),
      ],
    },
    {
      rowId: '1.25',
      slug: 'theme-fonts',
      title: 'Theme fonts test',
      theme: (xml) =>
        replaceOnce(
          replaceOnce(
            xml,
            /<a:majorFont><a:latin typeface="Aptos Display"[^>]*\/><a:ea typeface=""\/><a:cs typeface=""\/>/u,
            '<a:majorFont><a:latin typeface="Georgia"/><a:ea typeface="MS Gothic"/><a:cs typeface="Times New Roman"/>',
          ),
          /<a:minorFont><a:latin typeface="Aptos"[^>]*\/><a:ea typeface=""\/><a:cs typeface=""\/>/u,
          '<a:minorFont><a:latin typeface="Courier New"/><a:ea typeface="MS Mincho"/><a:cs typeface="Courier New"/>',
        ),
      groups: [
        group(
          'Latin theme fonts',
          example('<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/>', 'body theme font (Courier New)'),
          example('<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>', 'heading theme font (Georgia)'),
          example(
            '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>',
            'heading theme font that overrides Arial',
          ),
        ),
        group(
          'East Asian theme fonts',
          item(
            'I am ',
            run(
              '<w:rFonts w:eastAsiaTheme="minorEastAsia" w:hint="eastAsia"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/>',
              JAPANESE,
            ),
            ' body East Asian theme font (MS Mincho) example.',
          ),
          item(
            'I am ',
            run(
              '<w:rFonts w:eastAsiaTheme="majorEastAsia" w:hint="eastAsia"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/>',
              JAPANESE,
            ),
            ' heading East Asian theme font (MS Gothic) example.',
          ),
        ),
        group(
          'Complex script theme fonts',
          item(
            'I am ',
            run('<w:rFonts w:cstheme="minorBidi"/><w:rtl/>', ARABIC),
            ' body complex script theme font (Courier New) example.',
          ),
          item(
            'I am ',
            run('<w:rFonts w:cstheme="majorBidi"/><w:rtl/>', ARABIC),
            ' heading complex script theme font (Times New Roman) example.',
          ),
        ),
      ],
    },
    {
      rowId: '1.27',
      slug: 'embedded-fonts',
      title: 'Embedded fonts test',
      embeddedFont: {
        name: 'Geist',
        file: 'fonts/Geist-Regular.ttf',
        license: 'fonts/Geist-OFL.txt',
        fontKey: '{4E3B2C1D-5A6F-4B7C-8D9E-0F1A2B3C4D5E}',
      },
      groups: [
        group(
          'Embedded Geist font',
          example(`${font('Geist')}${size(36)}`, 'embedded Geist'),
          item(run(`${font('Geist')}${size(36)}`, 'The quick brown fox jumps over the lazy dog 0123456789')),
        ),
        group(
          'The same text in Arial',
          example(size(36), 'Arial'),
          item(run(size(36), 'The quick brown fox jumps over the lazy dog 0123456789')),
        ),
      ],
    },
    {
      rowId: '1.28',
      slug: 'font-substitution',
      title: 'Font substitution test',
      fonts:
        '<w:font w:name="SuperDoc Missing Serif"><w:panose1 w:val="02020603050405020304"/><w:charset w:val="00"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>' +
        '<w:font w:name="SuperDoc Missing Sans"><w:panose1 w:val="020B0604020202020204"/><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>' +
        '<w:font w:name="SuperDoc Missing Mono"><w:panose1 w:val="02070309020205020404"/><w:charset w:val="00"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font>' +
        '<w:font w:name="SuperDoc Missing Georgia"><w:altName w:val="Georgia"/><w:charset w:val="00"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font>' +
        '<w:font w:name="Segoe UI"><w:panose1 w:val="020B0502040204020203"/><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>',
      groups: [
        group(
          'Missing fonts with font table hints',
          example(font('SuperDoc Missing Serif'), 'a missing serif font'),
          example(font('SuperDoc Missing Sans'), 'a missing sans-serif font'),
          example(font('SuperDoc Missing Mono'), 'a missing monospace font'),
          example(font('SuperDoc Missing Georgia'), 'a missing font with Georgia as its alternate name'),
        ),
        group('A Windows font missing on macOS', example(font('Segoe UI'), 'Segoe UI')),
      ],
    },
    {
      rowId: '1.30',
      slug: 'special-symbols',
      title: 'Special symbols test',
      groups: [
        group(
          'Symbol characters (w:sym)',
          item('I am a ', sym('Wingdings', 'F04A'), ' Wingdings smiley example.'),
          item('I am a ', sym('Wingdings', 'F0FC'), ' Wingdings check mark example.'),
          item('I am a ', sym('Wingdings', 'F0FE'), ' Wingdings checked box example.'),
          item('I am a ', sym('Wingdings', 'F028'), ' Wingdings telephone example.'),
          item('I am an ', sym('Symbol', 'F061'), ' Symbol alpha example.'),
          item('I am a ', sym('Symbol', 'F0E5'), ' Symbol summation example.'),
        ),
        group(
          'Symbol fonts in typed text',
          item('I am ', run(font('Symbol'), 'p'), ', the letter p in the Symbol font, example.'),
          item('I am ', run(font('Wingdings'), 'J'), ', the letter J in Wingdings, example.'),
        ),
      ],
    },
    {
      rowId: '1.31',
      slug: 'special-characters',
      title: 'Special characters test',
      groups: [
        group(
          'Dashes, spaces and hyphens',
          item('I am an em dash — example.'),
          item('I am an en dash in 1–10 example.'),
          item('I am a nonbreaking space in 100 km example.'),
          item(
            'I am a nonbreaking hyphen in ',
            { xml: '<w:r><w:t>pre</w:t><w:noBreakHyphen/><w:t>approved</w:t></w:r>' },
            ' example.',
          ),
        ),
        group(
          'Line breaks in a narrow column',
          plain(
            [
              {
                xml: `<w:r><w:t xml:space="preserve">Optional hyphens: in</w:t>${SOFT_HYPHEN}<w:t>com</w:t>${SOFT_HYPHEN}<w:t>pre</w:t>${SOFT_HYPHEN}<w:t>hen</w:t>${SOFT_HYPHEN}<w:t>si</w:t>${SOFT_HYPHEN}<w:t>bil</w:t>${SOFT_HYPHEN}<w:t>i</w:t>${SOFT_HYPHEN}<w:t>ties.</w:t></w:r>`,
              },
            ],
            { pPr: NARROW_COLUMN },
          ),
          plain(
            [
              `Zero-width spaces: docs.superdoc.dev/${ZERO_WIDTH_SPACE}resources/${ZERO_WIDTH_SPACE}word-compatibility/`,
            ],
            { pPr: NARROW_COLUMN },
          ),
          plain(['Nonbreaking spaces: see Section 100 of the agreement.'], { pPr: NARROW_COLUMN }),
          plain(
            [
              {
                xml: '<w:r><w:t xml:space="preserve">Nonbreaking hyphens: state</w:t><w:noBreakHyphen/><w:t>of</w:t><w:noBreakHyphen/><w:t>the</w:t><w:noBreakHyphen/><w:t>art.</w:t></w:r>',
              },
            ],
            { pPr: NARROW_COLUMN },
          ),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '1.17':
      'Clear formatting is an editing command. A file stores formatting, not the command, so there is nothing to compare.',
  },
};
