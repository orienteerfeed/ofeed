import { gql } from '@apollo/client';

export type SignInUser = {
  id: number;
  firstname: string;
  lastname: string;
  email: string;
  role: 'USER' | 'ADMIN';
  organisation?: string | null;
  emergencyContact?: string | null;
};

export type SignInResponse = {
  signin: {
    accessToken: string;
    expiresIn: number;
    user: SignInUser;
  };
};

export type SignInVars = {
  input: {
    username: string;
    password: string;
    deviceId: string;
    deviceName: string;
  };
};

/** Browser sign-in; the API sets the HttpOnly refresh cookie on success. */
export const SIGNIN_MUTATION = gql`
  mutation SignIn($input: LoginInput) {
    signin(input: $input) {
      accessToken
      expiresIn
      user {
        id
        firstname
        lastname
        email
        role
        organisation
        emergencyContact
      }
    }
  }
`;

/** Headers that mark the request as a browser (cookie) session. */
export const WEB_SESSION_CONTEXT = {
  headers: { 'X-Ofeed-Session': 'web' },
} as const;
