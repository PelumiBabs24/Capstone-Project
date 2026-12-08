import QRCode from 'qrcode';

const QR_OPTIONS = Object.freeze({
  errorCorrectionLevel: 'M',
  margin: 4,
  width: 288,
  color: { dark: '#000000', light: '#FFFFFF' },
});

export function generateTicketQr(booking, ticketToken, encoder = QRCode) {
  if (booking?.status !== 'paid') return Promise.resolve(null);
  if (typeof ticketToken !== 'string' || ticketToken.length === 0) {
    return Promise.reject(new TypeError('A signed ticket token is required.'));
  }
  return encoder.toDataURL(ticketToken, { ...QR_OPTIONS, color: { ...QR_OPTIONS.color } });
}

export function ticketDisplayReducer(state, action) {
  switch (action.type) {
    case 'store':
      return {
        ...state,
        [action.reference]: {
          token: action.token,
          qrImage: action.qrImage ?? '',
          visible: true,
        },
      };
    case 'qr-ready': {
      const ticket = state[action.reference];
      if (!ticket) return state;
      return { ...state, [action.reference]: { ...ticket, qrImage: action.qrImage } };
    }
    case 'hide': {
      const ticket = state[action.reference];
      if (!ticket || !ticket.visible) return state;
      return { ...state, [action.reference]: { ...ticket, visible: false } };
    }
    case 'show': {
      const ticket = state[action.reference];
      if (!ticket || ticket.visible) return state;
      return { ...state, [action.reference]: { ...ticket, visible: true } };
    }
    case 'retain-paid': {
      const references = new Set(action.references);
      return Object.fromEntries(
        Object.entries(state).filter(([reference]) => references.has(reference)),
      );
    }
    default:
      return state;
  }
}
