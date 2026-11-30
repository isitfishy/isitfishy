const mockClient = {
  check: jest.fn(),
  report: jest.fn(),
  checkFile: jest.fn(async () => ({ verdict: 'high' })),
  checkHash: jest.fn(async () => ({ verdict: 'medium' })),
};

jest.mock('@isitfishy/api-client', () => ({
  ...jest.requireActual('@isitfishy/api-client'),
  createApiClient: () => mockClient,
}));

// Loaded after mockClient exists: the client is created as soon as the module loads.
let fileApi: import('../files').FileApi;
beforeAll(() => {
  fileApi = (require('../api') as typeof import('../api')).fileApi;
});

describe('fileApi', () => {
  it('sends an upload through the client unchanged', async () => {
    const upload = { uri: 'file:///cache/a.pdf', name: 'a.pdf', type: 'application/pdf' };
    await expect(fileApi.checkFile(upload)).resolves.toEqual({ verdict: 'high' });
    expect(mockClient.checkFile).toHaveBeenCalledWith(upload);
  });

  it('sends only the SHA-256 for a hash check', async () => {
    const sha = 'f'.repeat(64);
    await expect(fileApi.checkHash(sha)).resolves.toEqual({ verdict: 'medium' });
    expect(mockClient.checkHash).toHaveBeenCalledWith(sha);
  });
});
