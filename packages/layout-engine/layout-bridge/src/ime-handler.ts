export interface ImeState {
  active: boolean;
  text: string;
  start: number;
  end: number;
}

export class ImeHandler {
  private state: ImeState = { active: false, text: '', start: 0, end: 0 };
  private layoutDebounceActive: boolean = false;

  onCompositionStart(event: CompositionEvent): void {
    this.state = {
      active: true,
      text: event.data || '',
      start: 0,
      end: 0,
    };
    this.layoutDebounceActive = true;
  }

  onCompositionUpdate(event: CompositionEvent): void {
    if (this.state.active) {
      this.state.text = event.data || '';
    }
  }

  onCompositionEnd(event: CompositionEvent): void {
    this.state = {
      active: false,
      text: event.data || '',
      start: 0,
      end: 0,
    };
    this.layoutDebounceActive = false;
  }

  isActive(): boolean {
    return this.state.active;
  }

  getCompositionText(): string {
    return this.state.text;
  }

  shouldDeferLayout(): boolean {
    return this.layoutDebounceActive && this.state.active;
  }

  getState(): ImeState {
    return { ...this.state };
  }

  reset(): void {
    this.state = { active: false, text: '', start: 0, end: 0 };
    this.layoutDebounceActive = false;
  }
}
