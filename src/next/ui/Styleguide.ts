import { h, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { ParamDef } from '../params/types';
import { params } from '../params';
import { Button, Icon, Select, Switch } from './primitives';
import { NumberControl } from './NumberControl';
import { Tabs, Toolbar, type ToolId } from './composites';
import { Dialog, Inspector, Popover } from './overlays';
import { Preferences } from './Preferences';
import { notify, say, ui } from './state';

const numeric = (id: string) => params.get(id) as Extract<ParamDef, { kind: 'number' }>;
function Specimen({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ComponentChildren;
}) {
  return h(
    'section',
    { class: 'ui-specimen' },
    h('div', { class: 'ui-specimen-lead' }, h('h2', null, title), h('p', null, description)),
    h('div', { class: 'ui-specimen-body' }, children),
  );
}
export function Styleguide() {
  const [tool, setTool] = useState<ToolId>('stir'),
    [tab, setTab] = useState('simple');
  const [dialog, setDialog] = useState(false),
    [sheet, setSheet] = useState(false),
    [inspector, setInspector] = useState(true);
  const locale = ui.params.locale.value;
  return h(
    'main',
    { class: 'ui-guide', id: 'main', tabIndex: -1 },
    h(
      'header',
      { class: 'ui-guide-header' },
      h(
        'div',
        null,
        h('a', { href: '/#/play', class: 'ui-brand' }, h(Icon, { name: 'waves' }), 'Water2D'),
        h('h1', null, say('Composants de l’atelier', 'Workshop components')),
        h(
          'p',
          null,
          say(
            'Des prises simples autour de l’eau. Essayez les états, le clavier et la saisie précise.',
            'Simple controls around the water. Try states, keyboard navigation and precise input.',
          ),
        ),
      ),
      h(
        'div',
        { class: 'ui-stack' },
        h(Preferences, null),
        h('a', { class: 'ui-button ui-quiet', href: '/#/play' }, say('Ouvrir l’atelier', 'Open workshop')),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Couleurs et surfaces', 'Colors and surfaces'),
        description: say(
          'Un accent aquatique. Des panneaux opaques pour garder les textes lisibles.',
          'One aquatic accent. Opaque panels keep text readable.',
        ),
      },
      h(
        'ul',
        { class: 'ui-palette' },
        [
          ['--ui-bg', say('Fond', 'Background')],
          ['--ui-surface', say('Surface', 'Surface')],
          ['--ui-text', say('Texte', 'Text')],
          ['--ui-accent', say('Action', 'Action')],
          ['--ui-error', say('Erreur', 'Error')],
        ].map(([token, label]) =>
          h(
            'li',
            { key: token },
            h('span', { class: 'ui-swatch', style: { background: `var(${token})` }, 'aria-hidden': true }),
            label,
          ),
        ),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Actions', 'Actions'),
        description: say(
          'Un verbe visible, un état appuyé et une raison quand l’action est indisponible.',
          'Visible verbs, pressed state and a reason when an action is unavailable.',
        ),
      },
      h(
        'div',
        { class: 'ui-stack' },
        h(
          'div',
          { class: 'ui-row' },
          h(
            Button,
            {
              variant: 'primary',
              onClick: () => notify(say('Scène de démonstration enregistrée.', 'Demo scene saved.')),
            },
            say('Enregistrer la démo', 'Save demo'),
          ),
          h(
            Button,
            { icon: 'plus', onClick: () => setDialog(true) },
            say('Ajouter un objet', 'Add an object'),
          ),
          h(Button, { pressed: true }, say('Sélection active', 'Active selection')),
          h(
            Button,
            { disabled: true, label: say('Annuler : aucune modification', 'Undo: no changes') },
            say('Annuler', 'Undo'),
          ),
        ),
        h(
          'p',
          { class: 'ui-help' },
          say(
            'Annuler est indisponible : aucune modification dans cet exemple.',
            'Undo is unavailable: no changes in this example.',
          ),
        ),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Réglages précis', 'Precise controls'),
        description: say(
          'Le curseur et le champ partagent les bornes, le pas et la valeur appliquée du registre.',
          'Slider and field share the registry bounds, step and applied value.',
        ),
      },
      h(
        'div',
        { class: 'ui-controls-grid' },
        h(NumberControl, { def: numeric('tank.water'), store: ui.params }),
        h(NumberControl, { def: numeric('render.ssfrIor'), store: ui.params }),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Choix et bascules', 'Selections and switches'),
        description: say(
          'Contrôles natifs. La sélection et l’état restent compréhensibles sans couleur.',
          'Native controls. Selection and state remain clear without color.',
        ),
      },
      h(
        'div',
        { class: 'ui-controls-grid' },
        h(Select, {
          label: params.get('quality.preset').label[locale],
          value: ui.params.values.value['quality.preset'] as string,
          options: (params.get('quality.preset') as Extract<ParamDef, { kind: 'enum' }>).options.map(
            (option) => ({ value: option.value, label: option.label[locale] }),
          ),
          onChange: (value: string) => ui.params.apply({ 'quality.preset': value }),
        }),
        h(
          'div',
          { class: 'ui-stack' },
          h(Switch, {
            label: say('Activer le robinet', 'Enable tap'),
            checked: ui.params.values.value['emitter.tapOn'] as boolean,
            onChange: (value: boolean) => ui.params.apply({ 'emitter.tapOn': value }),
          }),
          h(Switch, {
            label: say('Retour dans le temps', 'Rewind'),
            checked: false,
            disabled: true,
            onChange: () => {},
            help: say('Indisponible dans cette démonstration.', 'Unavailable in this demo.'),
          }),
        ),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Outils', 'Tools'),
        description: say(
          'Une entrée Tab, puis les flèches et Début/Fin. Le trait marque l’outil actif.',
          'One Tab stop, then arrows and Home/End. The underline marks the active tool.',
        ),
      },
      h(
        'div',
        { class: 'ui-stack' },
        h(Toolbar, { value: tool, onChange: setTool }),
        h(
          'p',
          { class: 'ui-help' },
          `${say('Outil actif', 'Active tool')} : ${say(
            {
              stir: 'Agiter',
              pour: 'Verser',
              add: 'Ajouter',
              grab: 'Saisir',
              select: 'Sélectionner',
              material: 'Matière',
            }[tool],
            { stir: 'Stir', pour: 'Pour', add: 'Add', grab: 'Grab', select: 'Select', material: 'Material' }[
              tool
            ],
          )}`,
        ),
      ),
    ),
    h(
      Specimen,
      {
        title: say('Onglets et propriétés', 'Tabs and properties'),
        description: say(
          'Simple d’abord. Les détails sont accessibles au clavier dans Lab.',
          'Simple first. Details are keyboard accessible in Lab.',
        ),
      },
      h(Tabs, {
        label: say('Niveau de réglages', 'Settings level'),
        value: tab,
        onChange: setTab,
        items: [
          {
            id: 'simple',
            label: 'Simple',
            content: h(
              'dl',
              { class: 'ui-properties' },
              h('dt', null, say('Objet', 'Object')),
              h('dd', null, say('Canard', 'Duck')),
              h('dt', null, say('Matière', 'Material')),
              h('dd', null, say('Bois', 'Wood')),
            ),
          },
          {
            id: 'lab',
            label: 'Lab',
            content: h(
              'p',
              { class: 'ui-help' },
              say(
                'Les mesures physiques apparaîtront avec le moteur. Aucune mesure dans cet exemple.',
                'Physical measurements will appear with the backend. No measurements in this example.',
              ),
            ),
          },
        ],
      }),
    ),
    h(
      Specimen,
      {
        title: say('Panneaux et messages', 'Panels and messages'),
        description: say(
          'Échap ferme les superpositions. Un dialogue conserve le focus, puis le rend à son déclencheur.',
          'Escape closes overlays. A dialog contains focus, then returns it to its trigger.',
        ),
      },
      h(
        'div',
        { class: 'ui-stack' },
        h(
          'div',
          { class: 'ui-row' },
          h(
            Popover,
            { label: say('Menu Scène', 'Scene menu') },
            h(
              'a',
              { href: '/#/play', class: 'ui-button ui-quiet' },
              say('Ouvrir l’atelier', 'Open workshop'),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'ui-button ui-quiet',
                'data-close-popover': true,
                onClick: () => notify(say('Copie de démonstration prête.', 'Demo copy ready.')),
              },
              say('Dupliquer la démo', 'Duplicate demo'),
            ),
          ),
          h(Button, { onClick: () => setDialog(true) }, say('Ouvrir le dialogue', 'Open dialog')),
          h(Button, { onClick: () => setSheet(true) }, say('Ouvrir la feuille', 'Open bottom sheet')),
          h(
            Button,
            { onClick: () => notify(say('La valeur a été appliquée.', 'The value was applied.')) },
            say('Afficher un message', 'Show a message'),
          ),
          !inspector &&
            h(Button, { onClick: () => setInspector(true) }, say('Ouvrir l’inspecteur', 'Open inspector')),
        ),
        inspector &&
          h(
            Inspector,
            { title: say('Propriétés du canard', 'Duck properties'), onClose: () => setInspector(false) },
            h(
              'dl',
              { class: 'ui-properties' },
              h('dt', null, say('Matière', 'Material')),
              h('dd', null, say('Bois', 'Wood')),
              h('dt', null, say('Masse', 'Mass')),
              h('dd', null, say('0,12 kg', '0.12 kg')),
            ),
            h(
              'p',
              { class: 'ui-help' },
              say('Exemple de propriétés, sans simulation.', 'Example properties, without simulation.'),
            ),
          ),
      ),
    ),
    h(
      Dialog,
      { open: dialog, onClose: () => setDialog(false), title: say('Ajouter un objet', 'Add an object') },
      h(
        'p',
        null,
        say(
          'Un canard pour essayer le dialogue. Cet exemple ne modifie pas une scène.',
          'A duck to try the dialog. This example does not change a scene.',
        ),
      ),
      h(
        'div',
        { class: 'ui-row' },
        h(
          Button,
          {
            variant: 'primary',
            onClick: () => {
              setDialog(false);
              notify(say('Canard choisi dans la démo.', 'Duck selected in demo.'));
            },
          },
          say('Choisir le canard', 'Choose duck'),
        ),
        h(Button, { onClick: () => setDialog(false) }, say('Annuler', 'Cancel')),
      ),
    ),
    h(
      Dialog,
      {
        open: sheet,
        onClose: () => setSheet(false),
        title: say('Réglages de l’outil', 'Tool settings'),
        sheet: true,
      },
      h(NumberControl, { def: numeric('tools.mR'), store: ui.params }),
      h(Button, { variant: 'primary', onClick: () => setSheet(false) }, say('Terminer', 'Done')),
    ),
    h(
      'footer',
      { class: 'ui-footer' },
      say(
        'Styleguide RF-40. Les états montrés servent à vérifier l’interface.',
        'RF-40 styleguide. These states are for interface verification.',
      ),
    ),
  );
}
