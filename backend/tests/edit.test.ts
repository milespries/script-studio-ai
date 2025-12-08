import request from 'supertest'
import { app } from '../src/app'
import axios from 'axios'

jest.mock('axios')
const mockedAxios = axios as jest.Mocked<typeof axios>

describe('POST /api/edit', () => {
  const ORIGINAL_ENV = process.env

  beforeEach(() => {
    jest.resetAllMocks()
    process.env = {
      ...ORIGINAL_ENV,
      OPENROUTER_BASE_URL: 'https://openrouter.example/api/v1',
      OPENROUTER_API_KEY: 'demo-api-key',
      OPENROUTER_MODEL: 'openai/gpt-4.1',
    }
  })

  afterAll(() => {
    process.env = ORIGINAL_ENV
  })

  it('returns 400 when script is missing', async () => {
    const res = await request(app).post('/api/edit').send({})

    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'script is required' })
  })

  it('returns 400 when start/end are invalid', async () => {
    const res = await request(app).post('/api/edit').send({
      script: 'Hello world',
      start: 'not-a-number',
      end: 5,
    })

    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'start and end must be numbers' })
  })

  it('returns 400 when start/end define an invalid range', async () => {
    const res = await request(app).post('/api/edit').send({
      script: 'Hello world',
      start: 6,
      end: 3,
    })

    expect(res.status).toBe(400)
    expect(res.body).toEqual({
      error: 'start and end must define a valid range',
    })
  })

  it('uses demo mode when no userApiKey is provided and returns replacement, mode, modelUsed', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: {
              content: JSON.stringify({ replacement: 'Hi universe' }),
            },
          },
        ],
      },
    } as any)

    const res = await request(app).post('/api/edit').send({
      script: 'Hello world',
      start: 0,
      end: 11,
      selectedText: 'Hello world',
      instruction: 'Make it more dramatic',
    })

    expect(res.status).toBe(200)
    expect(res.body.replacement).toBe('Hi universe')
    expect(res.body.mode).toBe('demo')
    expect(res.body.modelUsed).toBe('openai/gpt-4.1')

    const call = mockedAxios.post.mock.calls[0] as any[]
    const url = call[0]
    const body = call[1]
    const config = call[2]

    expect(url).toBe('https://openrouter.example/api/v1/chat/completions')
    expect(body.model).toBe('openai/gpt-4.1')
    expect(config.headers.Authorization).toBe('Bearer demo-api-key')
  })

  it('uses custom mode when userApiKey is provided', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                replacement: 'Custom rewritten line',
              }),
            },
          },
        ],
      },
    } as any)

    const res = await request(app).post('/api/edit').send({
      script: 'Original line',
      start: 0,
      end: 13,
      selectedText: 'Original line',
      instruction: 'Shorten this',
      userApiKey: 'user-key-123',
      userModel: 'openai/gpt-5.1',
    })

    expect(res.status).toBe(200)
    expect(res.body.replacement).toBe('Custom rewritten line')
    expect(res.body.mode).toBe('custom')
    expect(res.body.modelUsed).toBe('openai/gpt-5.1')

    const call = mockedAxios.post.mock.calls[0] as any[]
    const url = call[0]
    const body = call[1]
    const config = call[2]

    expect(url).toBe('https://openrouter.example/api/v1/chat/completions')
    expect(body.model).toBe('openai/gpt-5.1')
    expect(config.headers.Authorization).toBe('Bearer user-key-123')
  })

  it('falls back to raw content when JSON parsing fails', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        choices: [
          {
            // Not JSON, just plain text
            message: {
              content: 'Just some raw text from the model',
            },
          },
        ],
      },
    } as any)

    const res = await request(app).post('/api/edit').send({
      script: 'Original line',
      start: 0,
      end: 13,
      selectedText: 'Original line',
      instruction: 'Change this somehow',
    })

    expect(res.status).toBe(200)
    expect(res.body.replacement).toBe('Just some raw text from the model')
    expect(res.body.mode).toBe('demo')
    expect(res.body.modelUsed).toBe('openai/gpt-4.1')
  })

  it('returns 500 when OpenRouter call fails', async () => {
    mockedAxios.post.mockRejectedValueOnce(
      new Error('Upstream error from OpenRouter'),
    )

    const res = await request(app).post('/api/edit').send({
      script: 'Hello world',
      start: 0,
      end: 5,
      selectedText: 'Hello',
      instruction: 'Change greeting',
    })

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Failed to edit selection' })
  })

  it('returns 500 if demo key is missing and no userApiKey is provided', async () => {
    delete process.env.OPENROUTER_API_KEY

    const res = await request(app).post('/api/edit').send({
      script: 'Hello world',
      start: 0,
      end: 5,
      selectedText: 'Hello',
      instruction: 'Change greeting',
    })

    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Server not configured for AI' })
    expect(mockedAxios.post).not.toHaveBeenCalled()
  })
})