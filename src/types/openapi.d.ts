/**
 * OpenAPI TypeScript definitions
 * Generated stub - run `npm run openapi:types` on Linux/macOS for full types
 * 
 * Note: UNC paths in Windows prevent openapi-typescript from running.
 * This stub provides basic types for development.
 */

export interface paths {
  '/healthz': {
    get: {
      responses: {
        200: {
          content: {
            'application/json': {
              ok: boolean;
              uptime?: number;
              version?: string;
            };
          };
        };
      };
    };
  };
  
  '/api/assistant': {
    post: {
      requestBody: {
        content: {
          'application/json': {
            input: string;
            instance?: string;
            actor?: string;
            profile?: string;
          };
        };
      };
      responses: {
        200: {
          content: {
            'application/json': {
              ok: boolean;
              result?: Record<string, any>;
              error?: string;
              metadata?: {
                duration?: number;
                instance?: string;
                capability?: string;
              };
            };
          };
        };
      };
    };
  };
  
  '/api/jobs': {
    get: {
      parameters: {
        query?: {
          status?: 'pending' | 'running' | 'completed' | 'failed';
        };
      };
      responses: {
        200: {
          content: {
            'application/json': {
              items: Job[];
              total?: number;
              page?: number;
              pageSize?: number;
            };
          };
        };
      };
    };
    post: {
      requestBody: {
        content: {
          'application/json': {
            type: string;
            payload: Record<string, any>;
            priority?: number;
          };
        };
      };
      responses: {
        201: {
          content: {
            'application/json': Job;
          };
        };
      };
    };
  };
  
  '/api/jobs/{id}': {
    get: {
      parameters: {
        path: {
          id: string;
        };
      };
      responses: {
        200: {
          content: {
            'application/json': Job;
          };
        };
      };
    };
    delete: {
      parameters: {
        path: {
          id: string;
        };
      };
      responses: {
        204: {
          content: never;
        };
      };
    };
  };
}

export interface Job {
  id: string;
  type: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  payload?: Record<string, any>;
  result?: Record<string, any>;
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  progress?: number;
}

export interface components {
  schemas: {
    HealthResponse: {
      ok: boolean;
      uptime?: number;
      version?: string;
    };
    
    AssistantRequest: {
      input: string;
      instance?: string;
      actor?: string;
      profile?: string;
    };
    
    AssistantResponse: {
      ok: boolean;
      result?: Record<string, any>;
      error?: string;
      metadata?: {
        duration?: number;
        instance?: string;
        capability?: string;
      };
    };
    
    Job: Job;
    
    Error: {
      ok: false;
      error: string;
      code?: string;
      details?: Record<string, any>;
    };
  };
}
