-- Restore the deterministic first-contact greeting as a regular assistant
-- bubble, including its questionnaire, for databases that had an older
-- SYSTEM greeting with missing or incomplete metadata.
UPDATE "messages"
SET
  "role" = 'ASSISTANT'::"MessageRole",
  "meta" = COALESCE("meta", '{}'::jsonb) || jsonb_build_object(
    'proactive', true,
    'questionnaire', COALESCE(
      "meta"->'questionnaire',
      jsonb_build_object(
        'id', 'welcome-' || "conversation_id",
        'question', 'С чего начнём?',
        'selectionMode', 'single',
        'options', jsonb_build_array(
          jsonb_build_object(
            'id', 'photos',
            'label', 'Проверить фото',
            'description', 'Разобраться, почему фотографии не отображаются.'
          ),
          jsonb_build_object(
            'id', 'order',
            'label', 'Статус заказа',
            'description', 'Узнать текущий статус и этап выполнения заказа.'
          ),
          jsonb_build_object(
            'id', 'certificate',
            'label', 'Сертификат',
            'description', 'Посмотреть сведения о вашем сертификате.'
          ),
          jsonb_build_object(
            'id', 'manager',
            'label', 'Связаться с менеджером',
            'description', 'Передать вопрос сотруднику службы поддержки.'
          )
        )
      )
    )
  )
WHERE
  "text" = 'Здравствуйте! Помогу разобраться с сертификатом, заказом или фотографиями.'
  AND "role" IN ('SYSTEM'::"MessageRole", 'ASSISTANT'::"MessageRole");
