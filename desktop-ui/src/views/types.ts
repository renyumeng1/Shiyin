import { Song } from '../api/contract';

export interface ActiveListBinding {
  selectedSongs: Song[];
  selectedCount: number;
  selectingAll: boolean;
  onClearSelection: () => void;
  onDownloadSelected: () => void;
}
