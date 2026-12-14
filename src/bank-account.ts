// Typed domain error — lets callers distinguish business-rule violations
// from unexpected exceptions without string-matching error messages.
export class BankAccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankAccountError';
  }
}

export class BankAccount {
  private _balance = 0;

  get balance(): number {
    return this._balance;
  }

  deposit(amount: number): void {
    this.assertPositiveAmount(amount, 'Deposit must be positive');
    this._balance += amount;
  }

  withdraw(amount: number): void {
    this.assertSufficientFunds(amount);
    this._balance -= amount;
  }

  // Guard: amount must be > 0 for any transaction that adds funds.
  private assertPositiveAmount(amount: number, message: string): void {
    if (amount <= 0) throw new BankAccountError(message);
  }

  // Guard: prevent the balance from going negative.
  private assertSufficientFunds(amount: number): void {
    if (amount > this._balance) throw new BankAccountError('Insufficient funds');
  }
}
