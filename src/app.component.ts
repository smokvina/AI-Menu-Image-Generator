import { Component, ChangeDetectionStrategy, signal, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GeminiService } from './gemini.service';
import { Dish, ParsedMenu } from './models';
import JSZip from 'jszip';

type AppState = 'initial' | 'parsing' | 'verifying' | 'error';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [CommonModule],
})
export class AppComponent {
  geminiService = inject(GeminiService);

  state = signal<AppState>('initial');
  menu = signal<ParsedMenu | null>(null);
  errorMessage = signal<string | null>(null);
  isApiKeyMissing = signal<boolean>(!this.geminiService.isConfigured());

  isAllSelected = computed(() => {
    const currentMenu = this.menu();
    if (!currentMenu || this.totalDishes() === 0) return false;
    return this.selectedDishes().length === this.totalDishes();
  });

  selectedDishes = computed(() => {
    const currentMenu = this.menu();
    if (!currentMenu) return [];
    return currentMenu.categories.flatMap(cat => cat.items).filter(d => d.selected);
  });
  
  totalDishes = computed(() => {
    const currentMenu = this.menu();
    if (!currentMenu) return 0;
    return currentMenu.categories.flatMap(cat => cat.items).length;
  });

  successfulDishes = computed(() => {
    const currentMenu = this.menu();
    if (!currentMenu) return [];
    return currentMenu.categories.flatMap(cat => cat.items).filter(d => d.generationStatus === 'success' && d.imageUrl);
  });

  generatingCount = signal(0);
  isGenerating = computed(() => this.generatingCount() > 0);

  async handleFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) {
      return;
    }
    const file = input.files[0];

    this.state.set('parsing');
    this.errorMessage.set(null);
    try {
      const parsedMenu = await this.geminiService.parseMenu(file);
      this.menu.set(parsedMenu);
      this.state.set('verifying');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'An unknown error occurred.');
      this.state.set('error');
    }
  }

  toggleDishSelection(dishToToggle: Dish): void {
    this.menu.update(currentMenu => {
      if (!currentMenu) return null;
      return {
        ...currentMenu,
        categories: currentMenu.categories.map(category => ({
          ...category,
          items: category.items.map(dish => 
            dish.id === dishToToggle.id ? { ...dish, selected: !dish.selected } : dish
          )
        }))
      };
    });
  }

  toggleAllSelection(event: Event): void {
    const isChecked = (event.target as HTMLInputElement).checked;
    this.menu.update(currentMenu => {
      if (!currentMenu) return null;
      return {
        ...currentMenu,
        categories: currentMenu.categories.map(category => ({
          ...category,
          items: category.items.map(dish => ({ ...dish, selected: isChecked }))
        }))
      };
    });
  }
  
  private updateDishStatus(dishToUpdate: Dish, status: Dish['generationStatus'], imageUrl: string | null = null): void {
      this.menu.update(currentMenu => {
          if (!currentMenu) return null;
          return {
              ...currentMenu,
              categories: currentMenu.categories.map(category => ({
                  ...category,
                  items: category.items.map(dish =>
                      dish.id === dishToUpdate.id ? { ...dish, generationStatus: status, imageUrl: imageUrl !== null ? imageUrl : dish.imageUrl } : dish
                  )
              }))
          };
      });
  }

  async generateImageForDish(dish: Dish): Promise<void> {
    this.generatingCount.update(n => n + 1);
    this.updateDishStatus(dish, 'loading');
    try {
        const imageUrl = await this.geminiService.generateImage(dish.name, dish.description);
        this.updateDishStatus(dish, 'success', imageUrl);
    } catch (error) {
        this.updateDishStatus(dish, 'error');
    } finally {
        this.generatingCount.update(n => n - 1);
    }
  }

  generateSelectedImages(): void {
    const dishesToGenerate = this.selectedDishes().filter(d => d.generationStatus === 'idle' || d.generationStatus === 'error');
    dishesToGenerate.forEach(dish => this.generateImageForDish(dish));
  }

  downloadImage(dish: Dish): void {
    if (!dish.imageUrl) return;
    const a = document.createElement('a');
    a.href = dish.imageUrl;
    a.download = `${dish.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async downloadAllImages(): Promise<void> {
    const dishesToDownload = this.successfulDishes();
    if (dishesToDownload.length === 0) return;
    
    const zip = new JSZip();
    
    dishesToDownload.forEach(dish => {
      const base64Data = dish.imageUrl!.split(',')[1];
      const fileName = `${dish.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.jpg`;
      zip.file(fileName, base64Data, { base64: true });
    });
    
    const content = await zip.generateAsync({ type: 'blob' });
    
    const a = document.createElement('a');
    const url = URL.createObjectURL(content);
    a.href = url;
    a.download = 'menu_images.zip';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }

  resetApp(): void {
    this.state.set('initial');
    this.menu.set(null);
    this.errorMessage.set(null);
    this.generatingCount.set(0);
  }
}