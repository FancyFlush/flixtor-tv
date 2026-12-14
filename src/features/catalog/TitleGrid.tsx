import { children, createSignal, type JSX } from 'solid-js';
import { Column, VirtualGrid } from '@solidtv/solid/primitives';
import { Poster } from '../../ui/components';
import { titleKey, type Title, type Viewing } from '../../domain/models';
import { resumeViewing } from './catalog-state';
import type { DiscoveryTitle } from '../../services/cinemeta';
type GridTitle = Title | DiscoveryTitle;
const gridTitleKey = (title: GridTitle) => 'path' in title ? titleKey(title) : `discovery:${title.type}:${title.id}`;
const isLocalTitle = (title: GridTitle): title is Title => 'path' in title;
export function TitleGrid<T extends GridTitle = Title>(props: { header?: JSX.Element; up?(): boolean; titles: T[]; prefix: string; columns: number; width: number; height: number; rowGap?: number; initial?: number; autofocus?: boolean; landscape?: boolean; compact?: boolean; viewing?: Viewing[]; focus?(title: T, index: number): void; open(title: T): void; end(): void }) {
  const header = children(() => props.header);
  const rowGap = () => props.rowGap ?? (props.compact ? 18 : 28);
  const cardWidth = () => (props.width - (props.columns - 1) * rowGap() - 16 - props.columns) / props.columns;
  const rowHeight = () => cardWidth() * (props.landscape ? 0.5625 : 1.5) + (props.compact ? 48 : 78);
  const headerHeight = () => header() ? 82 : 0;
  const gridHeight = () => props.height - headerHeight();
  const visibleRows = () => Math.max(1, Math.floor((gridHeight() - 20 + rowGap()) / (rowHeight() + rowGap())));
  const [focusedIndex, setFocusedIndex] = createSignal(props.initial || 0);
  return <Column width={props.width} height={props.height} gap={0} scroll="none">
    {header()}
    <view width={props.width} height={gridHeight()} clipping={[20, 20, 20, 20]} forwardFocus={0}>
    <VirtualGrid each={props.titles} x={8} y={10} width={props.width - 16} height={gridHeight() - 20} gap={rowGap()} columns={props.columns} rows={visibleRows()} buffer={1} scroll="always" offset={10} selected={focusedIndex()} wrap={false}
      onUp={() => !!header() && focusedIndex() < props.columns && !!props.up?.()}
      onEndReachedThreshold={props.columns * 2} onEndReached={props.end}>
      {title => {
        const index = () => props.titles.findIndex(value => gridTitleKey(value) === gridTitleKey(title()));
        const viewing = () => {
          const current = title();
          return isLocalTitle(current) && props.viewing ? resumeViewing(props.viewing, current) : undefined;
        };
        const id = () => `${props.prefix}:0:${gridTitleKey(title())}`;
        return <Poster title={title()} width={cardWidth()} id={id()} landscape={props.landscape} compact={props.compact} viewing={viewing()}
          autofocus={props.autofocus !== false && (props.initial || 0) === index()} action={() => props.open(title())}
          onFocus={() => { const selected = index(); setFocusedIndex(selected); props.focus?.(title(), selected); if (selected >= props.titles.length - props.columns * 2) props.end(); }} />;
      }}
    </VirtualGrid>
    </view>
  </Column>;
}
