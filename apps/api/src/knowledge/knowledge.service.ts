import { Injectable } from '@nestjs/common';
import { KnowledgeRepository } from './knowledge.repository.js';

@Injectable()
export class KnowledgeService {
  constructor(private readonly knowledge: KnowledgeRepository) {}

  async search(query: string) {
    const tokens = [
      ...new Set(
        query
          .trim()
          .toLocaleLowerCase('ru-RU')
          .split(/[^\p{L}\p{N}]+/u)
          .filter((token) => token.length > 1),
      ),
    ].slice(0, 10);

    if (tokens.length === 0) return [];

    const articles = await this.knowledge.search(tokens);
    return articles
      .map((article) => ({
        article,
        score: tokens.reduce((score, token) => {
          const title = article.title.toLocaleLowerCase('ru-RU');
          const text = article.text.toLocaleLowerCase('ru-RU');
          return (
            score +
            (title.includes(token) ? 3 : 0) +
            (text.includes(token) ? 1 : 0)
          );
        }, 0),
      }))
      .filter(({ score }) => score > 0)
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.article.title.localeCompare(right.article.title, 'ru'),
      )
      .slice(0, 3)
      .map(({ article }) => ({
        id: article.id,
        title: article.title,
        text: article.text,
      }));
  }
}
