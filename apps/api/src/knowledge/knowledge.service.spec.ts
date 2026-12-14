import { Test } from '@nestjs/testing';
import { KnowledgeRepository } from './knowledge.repository.js';
import { KnowledgeService } from './knowledge.service.js';

describe('KnowledgeService', () => {
  it('ranks relevant articles and returns no more than three', async () => {
    const knowledge = {
      search: vi.fn().mockResolvedValue([
        {
          id: 'KB-01',
          title: 'Как посмотреть фотографии лозы',
          text: 'Фотографии опубликованы в личном кабинете.',
        },
        {
          id: 'KB-02',
          title: 'Личный кабинет',
          text: 'В кабинете можно увидеть данные.',
        },
        {
          id: 'KB-03',
          title: 'Фото',
          text: 'Посмотрите фотографии в кабинете.',
        },
        {
          id: 'KB-04',
          title: 'Другой вопрос',
          text: 'Общая информация.',
        },
      ]),
    };
    const module = await Test.createTestingModule({
      providers: [
        KnowledgeService,
        { provide: KnowledgeRepository, useValue: knowledge },
      ],
    }).compile();
    const service = module.get(KnowledgeService);

    const results = await service.search('фото в кабинете');

    expect(knowledge.search).toHaveBeenCalledWith(['фото', 'кабинете']);
    expect(results).toHaveLength(3);
    expect(results[0].id).toBe('KB-01');
  });

  it('skips repository calls for an empty query', async () => {
    const knowledge = { search: vi.fn() };
    const module = await Test.createTestingModule({
      providers: [
        KnowledgeService,
        { provide: KnowledgeRepository, useValue: knowledge },
      ],
    }).compile();
    const service = module.get(KnowledgeService);

    await expect(service.search('  ')).resolves.toEqual([]);
    expect(knowledge.search).not.toHaveBeenCalled();
  });
});
