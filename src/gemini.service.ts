import { Injectable } from '@angular/core';
import { GoogleGenAI, Type, Part } from '@google/genai';
import { ParsedMenu } from './models';

const menuSchema = {
  type: Type.OBJECT,
  properties: {
    categories: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'The category name, e.g., "Main Courses".' },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, description: 'The name of the dish.' },
                description: { type: Type.STRING, description: 'The description of the dish.' }
              },
              required: ['name']
            }
          }
        },
        required: ['name', 'items']
      }
    }
  },
  required: ['categories']
};

@Injectable({ providedIn: 'root' })
export class GeminiService {
  private ai: GoogleGenAI | null = null;
  private apiKey: string;

  constructor() {
    this.apiKey = (window as any).process?.env?.API_KEY || '';
    if (!this.apiKey) {
      console.error("API Key not found. Please ensure the API_KEY environment variable is set.");
      // In a real app, you might want to prevent initialization.
    } else {
        this.ai = new GoogleGenAI({ apiKey: this.apiKey });
    }
  }

  isConfigured(): boolean {
    return !!this.ai;
  }

  private async fileToGenerativePart(file: File): Promise<Part> {
    const base64EncodedDataPromise = new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (reader.result) {
          resolve((reader.result as string).split(',')[1]);
        } else {
          reject(new Error("Failed to read file."));
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
    
    return {
      inlineData: { data: await base64EncodedDataPromise as string, mimeType: file.type },
    };
  }

  async parseMenu(menuFile: File): Promise<ParsedMenu> {
    if (!this.ai) throw new Error('Gemini Service is not configured. API Key is missing.');

    const prompt = `You are a sophisticated menu analysis AI. Your task is to parse the following restaurant menu file and convert it into a structured JSON object. Identify all categories (e.g., "Appetizers", "Glavna Jela", "Desserts") and the individual dishes within each category. Extract the dish name and its description. Ignore prices, allergens, and any other non-essential information. Ensure the output strictly adheres to the provided JSON schema.`;

    try {
      const filePart = await this.fileToGenerativePart(menuFile);
      const response = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: { parts: [{ text: prompt }, filePart] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: menuSchema,
        },
      });

      const jsonText = response.text.trim();
      const parsedData = JSON.parse(jsonText);

      let idCounter = 0;
      parsedData.categories.forEach((category: any) => {
        category.items.forEach((item: any) => {
          item.id = ++idCounter;
          item.selected = true;
          item.generationStatus = 'idle';
          item.imageUrl = null;
          item.description = item.description || null;
        });
      });

      return parsedData as ParsedMenu;

    } catch (error) {
      console.error('Error parsing menu:', error);
      throw new Error('Failed to parse the menu. The AI could not understand the format.');
    }
  }

  async generateImage(dishName: string, description: string | null): Promise<string> {
    if (!this.ai) throw new Error('Gemini Service is not configured. API Key is missing.');

    const prompt = `Create an ultra-realistic, magazine-quality food photograph of "${dishName}". ${description || ''}. Plating style: elegant and minimalist on a ceramic, slightly textured plate. Lighting: soft, directional studio lighting from the side to create gentle shadows and highlight textures (chiaroscuro effect). The background should be a subtle, out-of-focus restaurant or dark wooden table scene. The focus should be razor-sharp on the main components of the dish, with a shallow depth of field. The image must look incredibly appetizing, emphasizing colors, steam (if applicable), and fresh ingredients. High resolution, detailed shot.`;

    try {
      const response = await this.ai.models.generateImages({
        model: 'imagen-4.0-generate-001',
        prompt: prompt,
        config: {
          numberOfImages: 1,
          outputMimeType: 'image/jpeg',
          aspectRatio: '4:3',
        },
      });
      
      if (response.generatedImages && response.generatedImages.length > 0) {
        const base64ImageBytes = response.generatedImages[0].image.imageBytes;
        return `data:image/jpeg;base64,${base64ImageBytes}`;
      } else {
        throw new Error('No image was generated by the API.');
      }
    } catch (error) {
      console.error(`Error generating image for ${dishName}:`, error);
      throw new Error(`Failed to generate an image for ${dishName}.`);
    }
  }
}